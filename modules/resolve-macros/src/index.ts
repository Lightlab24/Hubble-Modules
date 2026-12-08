import { AsyncResource } from "node:async_hooks";
import {
  createModuleDocumentClient,
  createModuleHelperClient,
  type HubbleModule,
  type ModuleFeedbackSubscription,
  type ModuleValues,
} from "@hubble/module-sdk";
import type { ModuleFrontendValue } from "@hubble/module-sdk/frontend";
import { editMacros, object, validateMacro, type Macro } from "./model.js";
import { boundLayer, clipLayers, readLayerView, unknownLayer, type ClipLayer, type LayerView } from "./clip-layers.js";
import {
  afterPress, NODE_OFF, NODE_ON, nodeStates, readNodeView, switchSignature, switchSteps, unknownNodes, withNodes,
  type NodeView,
} from "./node-feedback.js";

function selected(fields: ModuleValues) {
  return String(object(fields.values)["module.macro"] || fields.macroId || "");
}
const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));
/** Background reads of Resolve for key feedback: clip layers and Switch node states. */
const pollMs = 1500;
export default {
  createInstance(context) {
    if (!context.services)
      throw new Error("Resolve requires Hubble workspace services.");
    const documents = createModuleDocumentClient(context.services);
    const helper = createModuleHelperClient(context.services, "resolve");
    let subscriptions: readonly ModuleFeedbackSubscription[] = [];
    let saved: Macro[] = [];
    let last: Record<string, any> = { status: "idle" };
    let revision: string | null = null;
    let executing = false;
    let generation = 0;
    let layers = unknownLayer("Reading the Resolve graph…");
    const lifetime = new AbortController();
    // Hubble ends a helper call when the request it was made in ends. Background reads start outside
    // any request, so the read that follows a press isn't cancelled as the press returns.
    const outside = new AsyncResource("ResolveBackgroundReads");
    const background = (task: () => unknown) => void outside.runInAsyncScope(task);
    let layerEpoch = 0;
    let layerRead: Promise<LayerView> | undefined;
    let pollTimer: ReturnType<typeof setTimeout> | undefined;
    // Node states by macro ID. A run moves the epoch on, so a read begun before it is dropped.
    let nodes: Record<string, NodeView> = {};
    let nodeEpoch = 0;
    let nodeRead: { epoch: number; reading: Map<string, string>; done: Promise<void> } | undefined;
    type Guess = { before: Record<string, NodeView>; after: Record<string, NodeView> };
    function publish() {
      if (lifetime.signal.aborted) return;
      context.publishState({
        phase: "ready",
        message: null,
        observedAt: new Date().toISOString(),
        values: {
          revision, generation, last, layers,
          nodes: Object.fromEntries(Object.entries(nodes).map(([id, view]) => [id, { state: view.state, message: view.message }])),
        },
      });
      for (const sub of subscriptions) {
        const id = selected(sub.fields),
          macro = saved.find((m) => m.id === id);
        if (!id) {
          // No macro chosen yet: nothing to show and nothing wrong.
          context.publishFeedback({ ...sub, observedAt: new Date().toISOString(), state: "inactive", appearance: {} });
          continue;
        }
        const layer = boundLayer(id);
        if (layer) {
          const active = layers.active === layer;
          const color = active ? "#FFB54D" : null;
          context.publishFeedback({
            ...sub,
            observedAt: layers.graph ? new Date().toISOString() : null,
            state: !layers.available.includes(layer) ? "unavailable" : active ? "active" : "inactive",
            appearance: { backgroundColor: color, cells: { "module.macro": { color, label: "Clip - " + layer } } },
          });
          continue;
        }
        const switches = macro ? switchSignature(macro) : "[]";
        if (macro && switches !== "[]") {
          // A macro that switches nodes shows them as Resolve has them now, not how its last run went.
          const view = nodes[id];
          const busy = last.macroId === id && ["waiting", "running"].includes(last.status);
          const state = busy || !view || view.steps !== switches ? "unavailable" : view.state;
          context.publishFeedback({
            ...sub,
            observedAt: state === "unavailable" ? null : new Date().toISOString(),
            state,
            // On and Off each light the key the way its Feedback cell says; a node that can't be read lights neither.
            appearance: {
              triggers: state === "active" ? [NODE_ON] : state === "inactive" ? [NODE_OFF] : [],
              cells: { "module.macro": { color: null, label: macro.name } },
            },
          });
          continue;
        }
        context.publishFeedback({
          ...sub,
          observedAt: new Date().toISOString(),
          state:
            !macro ||
            (last.macroId === id &&
              ["error", "waiting", "running"].includes(last.status))
              ? "unavailable"
              : last.macroId === id && last.status === "done"
                ? "active"
                : "inactive",
          appearance: {
            cells: {
              "module.macro": {
                color: null,
                label: macro?.name || "Missing macro",
              },
            },
          },
        });
      }
    }
    async function read(signal: AbortSignal) {
      const doc = await documents.read("macros", signal);
      const macros = object(doc.value).macros;
      if (!Array.isArray(macros))
        throw new Error("The saved macro document could not be read.");
      saved = macros.map((macro) => validateMacro(macro));
      revision = doc.revision;
      return doc;
    }
    async function callDevice(
      method: string,
      value: ModuleFrontendValue,
      signal: AbortSignal,
    ) {
      const started = await helper.start(signal);
      if (started.status !== "helper" || started.state !== "ready")
        throw new Error(
          "Hubble could not start the Resolve helper on this Mac.",
        );
      return await helper.call(method, value, signal);
    }
    function acceptLayers(next: LayerView) {
      if (JSON.stringify(layers) !== JSON.stringify(next)) {
        layers = next;
        publish();
      }
      return layers;
    }
    function refreshLayers(fromPage: boolean): Promise<LayerView> {
      if (executing || lifetime.signal.aborted) return Promise.resolve(layers);
      if (layerRead) return layerRead;
      const epoch = layerEpoch;
      const read = fromPage
        ? callDevice("clipLayers", {}, lifetime.signal)
        : helper.call("clipLayers", {}, lifetime.signal);
      layerRead = read.then(readLayerView)
        .catch(e => unknownLayer(e instanceof Error ? e.message : String(e)))
        .then(next => epoch === layerEpoch ? acceptLayers(next) : layers)
        .finally(() => { layerRead = undefined; });
      return layerRead;
    }
    const wantsLayers = () => subscriptions.some(sub => boundLayer(selected(sub.fields)));
    /** Saved macros on subscribed keys that have at least one Switch node step. */
    function nodeMacros() {
      const ids = new Set(subscriptions.map(sub => selected(sub.fields)));
      return saved.filter(macro => ids.has(macro.id) && switchSteps(macro).length > 0);
    }
    function acceptNodes(next: Record<string, NodeView>) {
      const keep = new Set(nodeMacros().map(macro => macro.id));
      const merged = Object.fromEntries(Object.entries({ ...nodes, ...next }).filter(([id]) => keep.has(id)));
      if (JSON.stringify(merged) !== JSON.stringify(nodes)) {
        nodes = merged;
        publish();
      }
    }
    /** One read-only helper call for every subscribed key's Switch node steps. */
    function refreshNodes(): Promise<void> {
      if (executing || lifetime.signal.aborted) return Promise.resolve();
      const wanted = nodeMacros().map(macro => ({ id: macro.id, steps: switchSteps(macro), signature: switchSignature(macro) }));
      if (nodeRead) {
        // A read begun before a run, or one that misses a key added or edited since, is read again after it.
        const reading = nodeRead.reading;
        const current = nodeRead.epoch === nodeEpoch && wanted.every(m => reading.get(m.id) === m.signature);
        return current ? nodeRead.done : nodeRead.done.then(refreshNodes);
      }
      if (!wanted.length) return Promise.resolve();
      const epoch = nodeEpoch;
      const request = { macros: wanted.map(({ id, steps }) => ({ id, steps })) } as ModuleFrontendValue;
      const done: Promise<void> = helper.call("nodeStates", request, lifetime.signal)
        .then(value => {
          const states = object(object(value).macros);
          return wanted.map(m => [m.id, readNodeView(states[m.id], m.signature)] as const);
        })
        .catch(error => wanted.map(m => [m.id, unknownNodes(errorText(error), m.signature)] as const))
        .then(next => { if (epoch === nodeEpoch) acceptNodes(Object.fromEntries(next)); })
        .finally(() => { if (nodeRead?.done === done) nodeRead = undefined; });
      nodeRead = { epoch, reading: new Map(wanted.map(m => [m.id, m.signature])), done };
      return done;
    }
    function schedulePolling() {
      if (pollTimer || lifetime.signal.aborted || (!wantsLayers() && nodeMacros().length === 0)) return;
      background(() => {
        pollTimer = setTimeout(async () => {
          if (wantsLayers()) await refreshLayers(false);
          await refreshNodes();
          pollTimer = undefined;
          schedulePolling();
        }, pollMs);
      });
    }
    /** Shows at once what pressing a macro's key will leave its nodes at, on every key that shows them. */
    function predict(id: string): Guess | undefined {
      const macro = saved.find((m) => m.id === id), view = nodes[id];
      if (!macro || !view?.switches || view.steps !== switchSignature(macro)) return undefined;
      const states = afterPress(view.switches);
      const before = nodes;
      nodes = Object.fromEntries(Object.entries(nodes).map(([key, v]) => [key, withNodes(v, states)]));
      publish();
      return { before, after: nodes };
    }
    /** Keys still showing a press that didn't happen go back to what was read before it. */
    function unpredict(guess: Guess | undefined) {
      if (!guess) return;
      nodes = Object.fromEntries(Object.entries(nodes).map(([id, view]) =>
        [id, view === guess.after[id] && guess.before[id] ? guess.before[id] : view]));
    }
    /** A run's readback shows on its own key and on every other key whose nodes it switched. */
    function acceptReadback(id: string, view: NodeView) {
      const states = nodeStates(view.switches ?? []);
      nodes = { ...Object.fromEntries(Object.entries(nodes).map(([key, v]) => [key, withNodes(v, states)])), [id]: view };
    }
    async function selectLayer(layer: ClipLayer, signal: AbortSignal) {
      if (executing) throw new Error("Another Resolve command is already executing.");
      executing = true;
      layerEpoch++;
      try {
        const next = readLayerView(await callDevice("selectClipLayer", { layer }, signal));
        if (next.active !== layer) throw new Error("Resolve did not confirm Clip - " + layer + ".");
        return acceptLayers(next);
      } catch (error) {
        acceptLayers(unknownLayer(error instanceof Error ? error.message : String(error)));
        throw error;
      } finally {
        executing = false;
      }
    }
    async function run(
      method: string,
      input: Record<string, any>,
      signal: AbortSignal,
    ) {
      if (executing) throw new Error("A Resolve macro is already executing.");
      executing = true;
      const switching = method === "run" || method === "resume";
      if (switching) nodeEpoch++;
      // A Switch node key shows what the press will leave before Resolve answers; the readback confirms it.
      let guess = method === "run" ? predict(String(input.id ?? "")) : undefined;
      let request: ModuleFrontendValue = input;
      let macroName = "";
      let ran: Macro | undefined;
      try {
        if (method === "run") {
          await read(signal);
          const macro = saved.find((m) => m.id === input.id);
          if (!macro)
            throw new Error(
              "This macro was deleted. Choose another macro in the Resolve column.",
            );
          macroName = macro.name;
          ran = macro;
          // The macro was edited since its key was read: what the key showed for the press doesn't hold.
          if (guess && nodes[macro.id]?.steps !== switchSignature(macro)) {
            unpredict(guess);
            guess = undefined;
            publish();
          }
          try {
            request = validateMacro(macro, true);
          } catch (error) {
            // Nothing was sent to Resolve. Say which step is unfinished, as a run result.
            unpredict(guess);
            last = { status: "error", name: macro.name, macroId: macro.id, completed: 0, total: macro.steps.length, message: (error as Error).message, results: [] };
            generation++;
            publish();
            return last;
          }
        }
        const reply = object(await callDevice(method, request, signal));
        if (!["done", "waiting", "error", "cancelled"].includes(reply.status))
          throw new Error("Invalid Resolve execution result.");
        const { feedback, ...result } = reply;
        if (ran && switchSteps(ran).length) {
          // The run's own readback replaces what the keys showed for the press, without waiting for the
          // next poll. A finished press whose nodes couldn't be read back keeps what its keys show until
          // the read that follows it.
          const view = readNodeView(feedback, switchSignature(ran));
          if (view.state !== "unavailable" || result.status !== "done") {
            unpredict(guess);
            acceptReadback(ran.id, view);
          }
        }
        last = result;
        generation++;
        publish();
        return result;
      } catch (error) {
        if (guess) {
          unpredict(guess);
          publish();
        }
        if (method === "run" && macroName) {
          let observed: Record<string, any> = {};
          if (!signal.aborted) {
            try {
              observed = object(await callDevice("status", {}, signal));
            } catch {
              /* Keep the original failure. */
            }
          }
          last = ["waiting", "running"].includes(observed.status)
            ? observed
            : {
                status: "error",
                name: macroName,
                macroId: input.id,
                completed: 0,
                total: object(request).steps.length,
                message: String((error as Error).message).slice(0, 950),
              };
          generation++;
          publish();
        }
        throw error;
      } finally {
        executing = false;
        // A run can switch nodes other keys show, so read them all again straight away.
        if (switching) background(refreshNodes);
      }
    }
    return {
      async start() {
        await read(new AbortController().signal);
        // The host only permits helper startup during startup or an explicit command.
        // Start the lightweight bridge here so background matrix feedback can make read-only calls.
        await helper.start(lifetime.signal).catch(() => undefined);
        publish();
      },
      dispose() {
        lifetime.abort();
        clearTimeout(pollTimer);
        subscriptions = [];
      },
      async subscribeFeedback(wanted) {
        subscriptions = wanted;
        if (wantsLayers()) await refreshLayers(false);
        // Node keys show what is known now and update when Resolve has been read.
        publish();
        background(refreshNodes);
        schedulePolling();
      },
      async discoverChoices(q, { signal }) {
        if (q.provider !== "macros")
          throw new Error("Unknown choice provider.");
        await read(signal);
        const rev = "macros:" + (revision || "initial");
        const offset = q.cursor === null ? 0 : Number(q.cursor);
        // Only the macros saved on the Resolve page. Clip - IDT and Clip - ADJ are no longer
        // offered; a button saved with one by 1.2.9 or earlier still runs it.
        const choices = saved.map(m => ({ id: m.id, label: m.name }))
          .filter(item => item.label.toLowerCase().includes(q.search.toLowerCase()))
          .sort((a, b) => a.label.localeCompare(b.label));
        if (
          !Number.isSafeInteger(offset) ||
          offset < 0 ||
          offset > choices.length ||
          (q.cursor && q.catalogRevision !== rev)
        )
          throw new Error("Refresh macro choices.");
        return {
          revision: rev,
          choices: choices.slice(offset, offset + q.limit),
          nextCursor:
            offset + q.limit < choices.length ? String(offset + q.limit) : null,
        };
      },
      async call(method, request, { signal }) {
        if (method !== "page.macros")
          throw new Error("Unknown Resolve command.");
        const cmd = object(request).commandId,
          input = object(object(request).value);
        if (cmd === "read") {
          await read(signal);
          return { macros: saved, revision };
        }
        if (cmd === "discover")
          return await callDevice("discover", input, signal);
        if (cmd === "clipLayers") return await refreshLayers(true);
        if (cmd === "selectClipLayer") {
          const layer = clipLayers.find(value => value === input.layer);
          if (!layer) throw new Error("Choose IDT or ADJ.");
          return await selectLayer(layer, signal);
        }
        if (cmd === "status") {
          last = object(await callDevice("status", {}, signal));
          return last;
        }
        if (["run", "resume", "cancel"].includes(cmd))
          return await run(cmd, input, signal);
        if (cmd !== "save" && cmd !== "delete")
          throw new Error("Unknown editor command.");
        // Each save changes one macro in what is saved now, so two windows never undo each other's macros.
        const doc = await read(signal);
        let next =
          cmd === "save"
            ? editMacros(saved, input.macro)
            : saved.filter((m) => m.id !== input.id);
        if (cmd === "save" && typeof input.before === "string") {
          // A new or duplicated macro takes its place in the list.
          const moved = next.find((m) => m.id === object(input.macro).id)!;
          const rest = next.filter((m) => m !== moved);
          const at = rest.findIndex((m) => m.id === input.before);
          next = at < 0 ? next : [...rest.slice(0, at), moved, ...rest.slice(at)];
        }
        if (JSON.stringify(next) === JSON.stringify(saved)) return { macros: saved, revision };
        const done = await documents.write(doc, { macros: next }, signal);
        const before = new Map(nodeMacros().map(macro => [macro.id, switchSignature(macro)]));
        saved = next;
        revision = done.revision;
        generation++;
        publish();
        // A key whose macro now switches other nodes, or none, is read again at once.
        if (nodeMacros().some(macro => before.get(macro.id) !== switchSignature(macro))) background(refreshNodes);
        schedulePolling();
        return { macros: saved, revision };
      },
      async execute(id, fields, { signal }) {
        if (id !== "run-macro")
          return {
            status: "failure",
            category: "invalid-config",
            message: "Unknown Resolve action.",
          };
        try {
          const choice = selected(fields);
          const layer = boundLayer(choice);
          if (layer) {
            const view = await selectLayer(layer, signal);
            return { status: "success", evidence: { kind: "response", summary: "Resolve shows " + view.graph + "." } };
          }
          const result = await run("run", { id: choice }, signal);
          return result.status === "done"
            ? {
                status: "success",
                evidence: { kind: "response", summary: result.message },
              }
            : {
                status: "failure",
                category: "rejected",
                message: String(
                  result.message +
                    (result.status === "waiting"
                      ? " Open Resolve in Hubble to continue."
                      : ""),
                ).slice(0, 950),
              };
        } catch (error) {
          return {
            status: "failure",
            category: signal.aborted ? "cancelled" : "unavailable",
            message: String((error as Error).message).slice(0, 950),
          };
        }
      },
    };
  },
} satisfies HubbleModule;
