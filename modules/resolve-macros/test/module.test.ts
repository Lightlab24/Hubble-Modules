import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import {
  createModuleHostServices,
  ModuleDocumentRequestSchema,
  ModuleDocumentSnapshotSchema,
  ModuleChoiceQuerySchema,
  ModuleChoicePageSchema,
  validateModuleFields,
  type ModuleJsonValue,
} from "@hubble/module-sdk";
import { createModuleHarness } from "@hubble/module-sdk/testing";
import { matrixTriggerFieldId, matrixTriggersFor } from "@hubble/module-sdk";
import integration from "../src/index.js";
import manifest from "../src/manifest.js";
import {
  defaults,
  describeStep,
  editMacros,
  blockedSettings,
  settingAllowed,
  stepMenu,
  stepProblem,
  toSettings,
  validateMacro,
  object,
  type Step,
} from "../src/model.js";

const actions = manifest.actions!;
// Hubble ends a helper call made during a request (a press, a subscription, a page command) when that
// request ends. asHost runs a request that way; calls made outside any request are never ended.
const operation = new AsyncLocalStorage<AbortSignal>();
async function asHost<T>(task: () => T | Promise<T>): Promise<T> {
  const ended = new AbortController();
  try {
    return await operation.run(ended.signal, task);
  } finally {
    ended.abort();
  }
}
const macro = (
  id: string,
  name: string,
  steps: Step[] = [{ ...defaults("switch"), node: "Look", mode: "toggle" }],
) => ({ id, name, steps });
function fixture() {
  const scope = {
    kind: "host" as const,
    workspaceId: randomUUID(),
    capabilityId: "lightlab-resolve",
  };
  let doc = ModuleDocumentSnapshotSchema.parse({
    workspaceId: scope.workspaceId,
    owner: {
      kind: "host",
      capabilityId: scope.capabilityId,
      moduleId: scope.capabilityId,
    },
    id: "macros",
    version: 1,
    revision: null,
    value: { macros: [] },
    canUndo: false,
    canRedo: false,
  });
  const calls: any[] = [];
  let reply = "done";
  let layerView = { graph: "Group Post Clip", active: null as string | null, available: ["IDT", "ADJ"] };
  let acceptLayer = true;
  // A stand-in for Resolve's nodes by label: true is On, false is Off, absent is no such node.
  const nodes = new Map<string, boolean>();
  let resolveOpen = true;
  let holdNodes: Promise<void> | undefined;
  let holdRun: Promise<void> | undefined;
  let runFails: string | undefined;
  // Where a press finds its nodes: an Auto step finds them on whatever clip is current then.
  let pressedOn = "timeline:";
  // The helper's rule: lit when every node is in its step's state, the last step for a node deciding.
  const keyState = (steps: any[], world: Map<string, boolean>): { [key: string]: ModuleJsonValue } => {
    const wanted = new Map<string, boolean>();
    const switches = steps.filter((s) => s.kind === "switch");
    for (const s of switches) {
      if (!world.has(s.node)) return { state: "unavailable", message: `No match for node “${s.node}”.` };
      wanted.set(s.node, s.mode !== "off");
    }
    return {
      state: [...wanted].every(([n, on]) => world.get(n) === on) ? "active" : "inactive", message: "", nodes: [],
      switches: switches.map((s) => ({ key: "timeline:" + s.node, mode: s.mode, on: world.get(s.node)! })),
    };
  };
  const services = createModuleHostServices(
    async (_method, raw, signal): Promise<ModuleJsonValue> => {
      signal?.throwIfAborted();
      const { service, input } = object(raw);
      if (service === "documents") {
        const q = ModuleDocumentRequestSchema.parse(input);
        if (q.method === "write") {
          assert.equal(q.expectedRevision, doc.revision);
          doc = {
            ...doc,
            value: q.value,
            revision: randomUUID(),
            canUndo: true,
          };
        }
        return { status: "document", document: doc };
      }
      assert.equal(service, "helpers");
      if (input.method === "start")
        return {
          status: "helper",
          helperId: "resolve",
          state: "ready",
          message: null,
          pid: 123,
        };
      calls.push(input);
      // Only a call made while its request is still under way ends with it.
      const ended = operation.getStore();
      if (ended && !ended.aborted) {
        const work = helperCall(input);
        return await new Promise<ModuleJsonValue>((resolve, reject) => {
          ended.addEventListener("abort", () => reject(new Error("The helper call ended with its request.")), { once: true });
          work.then(resolve, reject);
        });
      }
      return await helperCall(input);
    },
  );
  async function helperCall(input: any): Promise<ModuleJsonValue> {
    if (input.methodId === "nodeStates") {
      const world = new Map(nodes); // what Resolve had when the read began
      await holdNodes;
      if (!resolveOpen) throw new Error("Open Resolve and set Preferences › System › General › External scripting using to Local.");
      return { status: "result", value: { macros: Object.fromEntries(
        input.value.macros.map((m: any) => [m.id, keyState(m.steps, world)])) } };
    }
    if (input.methodId === "run" && nodes.size) {
      await holdRun;
      if (runFails) throw new Error(runFails);
      const steps = input.value.steps.filter((s: any) => s.kind === "switch");
      // A LUT step on node NO fails after the Switch node steps have run, as Resolve would.
      const fails = input.value.steps.some((s: any) => s.kind === "lut" && s.node === "NO");
      for (const s of steps) nodes.set(s.node, s.mode === "toggle" ? !nodes.get(s.node) : s.mode === "on");
      return { status: "result", value: {
        status: fails ? "error" : "done", id: "run-1", macroId: input.value.id, completed: fails ? steps.length : input.value.steps.length,
        total: input.value.steps.length, message: fails ? "No match for node “NO”." : "Completed", results: [],
        feedback: { ...keyState(steps, nodes), switches: (keyState(steps, nodes).switches as any[]).map((s) => ({ ...s, key: pressedOn + s.key.split(":")[1] })) },
      } };
    }
    if (input.methodId === "clipLayers" || input.methodId === "selectClipLayer") {
      if (input.methodId === "selectClipLayer" && acceptLayer) {
        assert.ok(layerView.available.includes(input.value.layer));
        layerView = { ...layerView, graph: "Clip - " + input.value.layer, active: input.value.layer };
      }
      return { status: "result", value: layerView };
    }
    return {
      status: "result",
      value: {
        status: reply,
        id: "run-1",
        macroId: input.value.id || "one",
        completed: reply === "done" ? 1 : 0,
        message:
          reply === "done"
            ? "Completed"
            : "Operator needs to copy the named still.",
      },
    };
  }
  const h = createModuleHarness(integration, {}, { scope, services });
  const page = (id: string, value: any = {}) =>
    h.instance.call!(
      "page.macros",
      { sectionId: "editor", commandId: id, value },
      h.execution(),
    );
  return {
    ...h,
    calls,
    page,
    revision: () => doc.revision,
    setReply: (value: string) => {
      reply = value;
    },
    showLayer: (graph: string, active: string | null, available: string[]) => {
      layerView = { graph, active, available };
    },
    ignoreSelection: () => { acceptLayer = false; },
    nodes,
    closeResolve: () => { resolveOpen = false; },
    hold: () => {
      let release!: () => void;
      holdNodes = new Promise<void>((done) => { release = done; });
      return () => { holdNodes = undefined; release(); };
    },
    holdRun: () => {
      let release!: () => void;
      holdRun = new Promise<void>((done) => { release = done; });
      return () => { holdRun = undefined; release(); };
    },
    failRun: (message: string | undefined) => { runFails = message; },
    pressOn: (where: string) => { pressedOn = where; },
  };
}
/** Lets pending helper replies and the feedback they publish run. */
async function settle(rounds = 20) {
  for (let i = 0; i < rounds; i++) await new Promise((done) => setImmediate(done));
}
/** The last feedback each key showed, as [label, state], in subscription order. */
function keys(h: ReturnType<typeof fixture>, ...ids: string[]) {
  return ids.map((id) => {
    const shown = object([...h.feedback].reverse().find((f) => object(object(f).fields).values?.["module.macro"] === id));
    return [object(shown.appearance).cells?.["module.macro"]?.label, shown.state, shown.observedAt === null];
  });
}
const key = (id: string) => ({ id: "macro-result", fields: { actionColumnId: "resolve", actionId: id, values: { "module.macro": id } } });
const press = (h: ReturnType<typeof fixture>, id: string) => asHost(() =>
  h.instance.execute("run-macro", { actionColumnId: "resolve", actionId: id, settings: {}, values: { "module.macro": id } }, h.execution()));
/** The triggers each key reported last: what lights it. */
function lights(h: ReturnType<typeof fixture>, ...ids: string[]) {
  return ids.map((id) => object(object([...h.feedback].reverse().find((f) => object(object(f).fields).values?.["module.macro"] === id)).appearance).triggers);
}
/** Every state a key showed from feedback number from on. */
const shown = (h: ReturnType<typeof fixture>, id: string, from: number) =>
  h.feedback.slice(from).filter((f) => object(object(f).fields).values?.["module.macro"] === id).map((f) => object(f).state);
const bake = (mode = "toggle", node = "BAKE") => ({ ...defaults("switch"), node, mode });
async function nodeKeys(t: TestContext, ...macros: ReturnType<typeof macro>[]) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const h = fixture();
  await h.instance.start();
  for (const m of macros) await h.page("save", { macro: m });
  t.after(() => h.instance.dispose());
  return h;
}
const reads = (h: ReturnType<typeof fixture>) => h.calls.filter((c) => c.methodId === "nodeStates").length;
test("save, search by name in Resolve column, rename and execute permanent ID", async () => {
  const h = fixture();
  await h.instance.start();
  await h.page("save", {
    revision: null,
    macro: macro("persistent", "HDR master"),
  });
  const q = ModuleChoiceQuerySchema.parse({
    version: 2,
    provider: "macros",
    draft: {},
    search: "hdr",
    cursor: null,
    limit: 12,
    requestRevision: 0,
  });
  const choices = ModuleChoicePageSchema.parse(
    await h.instance.discoverChoices!(q, h.execution()),
  );
  assert.deepEqual(choices.choices, [
    { id: "persistent", label: "HDR master" },
  ]);
  await h.page("save", {
    revision: h.revision(),
    macro: macro("persistent", "HLG delivery", [
      {
        ...defaults("switch"),
        node: "Output CST",
        level: "timeline",
        mode: "on",
      },
    ]),
  });
  const fields = {
    actionColumnId: "resolve",
    actionId: "b1",
    settings: {},
    values: { "module.macro": "persistent" },
  };
  validateModuleFields(actions[0].fields, fields);
  assert.equal(
    (await h.instance.execute("run-macro", fields, h.execution())).status,
    "success",
  );
  assert.equal(h.calls[0].value.name, "HLG delivery");
  assert.equal(h.calls[0].value.steps[0].node, "Output CST");
  assert.equal(manifest.matrix!.label, "Resolve");
  assert.equal(manifest.matrix!.primaryField, "module.macro");
  assert.equal(manifest.matrix!.fields[0].choiceProvider, "macros");
  assert.equal(
    (
      await h.instance.execute(
        "run-macro",
        { macroId: "persistent" },
        h.execution(),
      )
    ).status,
    "success",
  );
  assert.equal(h.calls.length, 2);
  await h.instance.dispose();
});
test("the Macro list offers only saved macros", async () => {
  const h = fixture();
  await h.instance.start();
  try {
    const q = ModuleChoiceQuerySchema.parse({
      version: 2, provider: "macros", draft: {}, search: "", cursor: null, limit: 12, requestRevision: 0,
    });
    assert.deepEqual((await h.instance.discoverChoices!(q, h.execution())).choices, []);
    await h.page("save", { macro: macro("hlg", "HLG") });
    await h.page("save", { macro: macro("709", "709") });
    const all = ModuleChoicePageSchema.parse(await h.instance.discoverChoices!(q, h.execution()));
    assert.deepEqual(all.choices, [{ id: "709", label: "709" }, { id: "hlg", label: "HLG" }]);
    const clip = await h.instance.discoverChoices!({ ...q, search: "Clip" }, h.execution());
    assert.deepEqual(clip.choices, []);
  } finally { await h.instance.dispose(); }
});
test("a row with no macro is not flagged, shows nothing and runs nothing", async () => {
  const h = fixture();
  await h.instance.start();
  try {
    // Hubble keeps a row with no macro unpublished, so a press runs nothing, and doesn't flag it.
    const field = manifest.matrix!.fields.find(f => f.id === "module.macro")!;
    assert.deepEqual([field.required, field.showIncompleteWarning], [true, false]);
    assert.ok(manifest.host.requiredFeatures!.includes("module-matrix-quiet-incomplete-v1"));
    for (const values of [{ "module.macro": "" }, {}] as Record<string, string>[]) {
      await h.instance.subscribeFeedback!([{ id: "macro-result", fields: { values } }], h.execution());
      const shown = object(h.feedback.at(-1));
      assert.equal(shown.state, "inactive");
      assert.deepEqual(shown.appearance, {});
    }
    assert.equal(h.calls.length, 0);
  } finally { await h.instance.dispose(); }
});
test("a button saved with a clip layer still shows it, follows Resolve, and requires matching graph readback", async () => {
  const h = fixture();
  await h.instance.start();
  try {
    const fields = (layer: string) => ({ values: { "module.macro": "clip-layer:" + layer } });
    await h.instance.subscribeFeedback!(["IDT", "ADJ"].map(layer => ({
      id: "macro-result", fields: fields(layer),
    })), h.execution());
    await h.page("clipLayers");
    assert.deepEqual(h.feedback.slice(-2).map(f => object(f).state), ["inactive", "inactive"]);
    assert.equal((await h.instance.execute("run-macro", fields("IDT"), h.execution())).status, "success");
    assert.deepEqual(h.feedback.slice(-2).map(f => object(f).state), ["active", "inactive"]);
    h.showLayer("Clip - ADJ", "ADJ", ["IDT", "ADJ"]);
    assert.equal(object(await h.page("clipLayers")).active, "ADJ");
    assert.deepEqual(h.feedback.slice(-2).map(f => object(f).state), ["inactive", "active"]);
    h.ignoreSelection();
    assert.equal((await h.instance.execute("run-macro", fields("IDT"), h.execution())).status, "failure");
    assert.deepEqual(h.feedback.slice(-2).map(f => object(f).state), ["unavailable", "unavailable"]);
    h.showLayer("Timeline", null, ["IDT"]);
    await h.page("clipLayers");
    assert.deepEqual(h.feedback.slice(-2).map(f => object(f).state), ["inactive", "unavailable"]);
    await assert.rejects(async () => h.page("selectClipLayer", { layer: "L3" }), /IDT or ADJ/);
    assert.ok(h.calls.every(call => ["clipLayers", "selectClipLayer"].includes(call.methodId)));
    assert.equal(h.revision(), null);
  } finally { await h.instance.dispose(); }
});
test("two windows save their own macros without undoing each other; a duplicate name and a removed macro are refused", async () => {
  const h = fixture();
  await h.instance.start();
  // Neither save carries the other's revision: each changes one macro in what is saved now.
  await h.page("save", { macro: macro("one", "Night") });
  await h.page("save", { macro: macro("two", "Afternoon") });
  const both = object(await h.page("read")).macros.map((m: any) => m.name);
  assert.deepEqual(both, ["Night", "Afternoon"]);
  await assert.rejects(async () => h.page("save", { macro: macro("three", "night") }), /already/);
  // A new macro takes the place the page gives it.
  await h.page("save", { macro: macro("copy", "Night copy"), before: "two" });
  assert.deepEqual(object(await h.page("read")).macros.map((m: any) => m.id), ["one", "copy", "two"]);
  // Saving the same thing again writes nothing.
  const revision = h.revision();
  await h.page("save", { macro: macro("copy", "Night copy") });
  assert.equal(h.revision(), revision);
  await h.page("delete", { id: "one" });
  const out = await h.instance.execute("run-macro", { values: { "module.macro": "one" } }, h.execution());
  assert.equal(out.status, "failure");
  assert.equal(h.calls.length, 0);
});
test("an unfinished macro saves as it is edited, and a run refuses it without touching Resolve", async () => {
  const h = fixture();
  await h.instance.start();
  await h.page("save", { macro: macro("empty", "Empty", []) });
  await h.page("save", { macro: macro("draft", "Draft", [{ ...defaults("switch"), node: "Look" }, defaults("lut")]) });
  const none = object(await h.page("run", { id: "empty" }));
  assert.deepEqual([none.status, none.message], ["error", "Add a step first."]);
  const half = object(await h.page("run", { id: "draft" }));
  assert.equal(half.status, "error");
  assert.match(half.message, /^Step 2 · /);
  assert.equal(h.calls.length, 0);
  const pressed = await h.instance.execute("run-macro", { values: { "module.macro": "draft" } }, h.execution());
  assert.equal(pressed.status, "failure");
  assert.equal(h.calls.length, 0);
  assert.equal(stepProblem(defaults("lut")), "Choose a node");
  assert.equal(stepProblem({ ...defaults("lut"), node: "Look" }), "Choose a LUT");
  assert.equal(stepProblem(defaults("settings")), "Choose at least one setting to change");
  assert.equal(stepProblem({ ...defaults("switch"), node: "Look" }), "");
});
test("button reports assisted edits as waiting and keeps page resume explicit", async () => {
  const h = fixture();
  await h.instance.start();
  await h.page("save", { revision: null, macro: macro("one", "Look") });
  h.setReply("waiting");
  const out = await h.instance.execute(
    "run-macro",
    { macroId: "one" },
    h.execution(),
  );
  assert.equal(out.status, "failure");
  h.setReply("done");
  await h.page("resume", { runId: "run-1" });
  assert.deepEqual(
    h.calls.map((c) => c.methodId),
    ["run", "resume"],
  );
});
test("workspace choices survive restart in the stored document, paginate and invalidate stale cursors", async () => {
  const h = fixture();
  await h.instance.start();
  await h.page("save", { revision: null, macro: macro("a", "A") });
  await h.page("save", { revision: h.revision(), macro: macro("b", "B") });
  const q = ModuleChoiceQuerySchema.parse({
    version: 2,
    provider: "macros",
    draft: {},
    search: "",
    cursor: null,
    limit: 1,
    requestRevision: 0,
  });
  const first = await h.instance.discoverChoices!(q, h.execution());
  const second = await h.instance.discoverChoices!(
    { ...q, cursor: first.nextCursor, catalogRevision: first.revision },
    h.execution(),
  );
  assert.equal(second.choices[0].label, "B");
  await h.page("save", { revision: h.revision(), macro: macro("b", "Night") });
  await assert.rejects(
    async () =>
      h.instance.discoverChoices!(
        { ...q, cursor: first.nextCursor, catalogRevision: first.revision },
        h.execution(),
      ),
    /Refresh/,
  );
  const other = fixture();
  await other.instance.start();
  assert.deepEqual(object(await other.page("read")).macros, []);
});
test("typed settings, exact names and ordered steps survive a save", () => {
  const steps = [
    { ...defaults("group"), group: "A Cam", clips: "selected", create: true },
    { ...defaults("lut"), node: 'Look: "A/B"', lut: "Film/Print.cube" },
    { ...defaults("resolution"), width: 4096, height: 2160 },
    { ...defaults("color"), scope: "project", key: "colorSpaceInputGamma", value: "Sony S-Log3" },
  ] as Step[];
  assert.deepEqual(validateMacro(macro("a", "Show", steps), true).steps, steps);
  assert.throws(() => editMacros([], macro("a", "Bad", [{ ...steps[3], scope: "timeline" }])), /unavailable/);
  assert.throws(() => validateMacro(macro("a", "Too long", Array(65).fill(steps[0]))), /64/);
});

test("one color step stores both profiles and keeps old single-property macros compatible", () => {
  const both: Step = { ...defaults("colorSpaces"), timelineProfile: "DaVinci WG/Intermediate", outputProfile: "custom", outputGamut: "P3-D65", outputGamma: "Gamma 2.2" };
  const old: Step = { ...defaults("color"), key: "colorSpaceOutputGamma", value: "Gamma 2.4" };
  assert.deepEqual(validateMacro(macro("pairs", "Show", [both, old]), true).steps, [both, old]);
  assert.throws(() => validateMacro(macro("pairs", "Show", [defaults("colorSpaces")]), true), /Choose a timeline or output/);
  assert.throws(() => validateMacro(macro("pairs", "Show", [{ ...both, outputGamma: "" }]), true), /output gamma/);
  const single = { ...defaults("colorSpaces"), outputProfile: "Rec.709-A" };
  assert.deepEqual(validateMacro(macro("pairs", "Show", [{ ...single, outputGamma: "stale" }])).steps, [single]);
});

test("Auto is the node layer for a node that exists, and never for a node or graph that can't be looked up", () => {
  for (const kind of ["switch", "lut", "stillNode"] as const) assert.equal(defaults(kind).level, "auto");
  for (const kind of ["addLut", "replace"] as const) {
    assert.equal(defaults(kind).level, "clip");
    assert.throws(() => validateMacro(macro("a", "A", [{ ...defaults(kind), level: "auto" }])), /node layer/);
  }
  const auto = { ...defaults("switch"), node: "Trim", mode: "off" };
  assert.deepEqual(validateMacro(macro("a", "A", [auto]), true).steps, [auto]);
  assert.equal(describeStep(auto), "Trim · Off");
  assert.equal(describeStep({ ...auto, level: "clip", layer: 2 }), "Trim · Off · Clip · Layer 2");
  assert.equal(describeStep({ ...auto, level: "clip", layer: 2 }, ["IDT", "ADJ"]), "Trim · Off · Clip · ADJ");
  assert.equal(describeStep({ ...auto, level: "post", group: "Show" }), "Trim · Off · Group post-clip · Show");
});

test("a setting Resolve refuses under a color science is blocked", () => {
  assert.equal(settingAllowed("timelineWorkingLuminanceMode", "davinciYRGB"), false);
  assert.equal(settingAllowed("timelineWorkingLuminanceMode", "davinciYRGBColorManagedv2"), true);
  assert.equal(settingAllowed("acesVersion", "davinciYRGBColorManagedv2"), false);
  assert.equal(settingAllowed("acesVersion", "acescct"), true);
  assert.equal(settingAllowed("colorSpaceOutput", "acescct"), false);
  assert.equal(settingAllowed("hdrMasteringOn", "davinciYRGB"), true);
  assert.equal(settingAllowed("timelineWorkingLuminanceMode", ""), true);
  const step: Step = { ...defaults("settings"), outputProfile: "Rec.2100 HLG", extras: [{ key: "timelineWorkingLuminanceMode", value: "HDR 1000" }, { key: "hdrMasteringOn", value: "1" }] };
  assert.deepEqual(blockedSettings(step, "davinciYRGB"), ["Working luminance mode"]);
  assert.deepEqual(blockedSettings(step, "acescct"), ["Output color space", "Working luminance mode"]);
  assert.deepEqual(blockedSettings(step, "davinciYRGBColorManagedv2"), []);
  // With the step's own color science the block is known without Resolve, so the step is unfinished.
  assert.equal(stepProblem({ ...step, science: "davinciYRGB" }), "Working luminance mode can’t be set with DaVinci YRGB color science");
  assert.equal(stepProblem({ ...step, science: "davinciYRGBColorManagedv2" }), "");
  assert.equal(stepProblem(step), "");
  // It still saves, so nothing typed is lost.
  validateMacro(macro("s", "S", [{ ...step, science: "davinciYRGB" }]));
});

test("Add step offers the five API-only steps; the two on-screen steps are left out but saved ones still validate", () => {
  assert.deepEqual(stepMenu.flatMap((group) => group.kinds), ["switch", "lut", "replace", "group", "settings"]);
  const copy = { ...defaults("stillNode"), node: "Look", still: "Hero", sourceNode: "03" };
  assert.deepEqual(validateMacro(macro("c", "C", [copy]), true).steps, [copy]);
  const saved = { ...defaults("addLut"), node: "Show print", lut: "Film/Print.cube" };
  assert.deepEqual(validateMacro(macro("a", "A", [saved]), true).steps, [saved]);
  assert.equal(describeStep(saved), "Show print · Print.cube · Clip · Layer 1");
});

test("Apply LUT to node can remove the LUT and switch the node on; older saved steps change neither", () => {
  const none = { ...defaults("lut"), node: "Output Lut", lut: "Left.cube", removeLut: true, nodeOn: true };
  const saved = validateMacro(macro("n", "N", [none]), true).steps[0];
  assert.equal(saved.lut, "");
  assert.equal(stepProblem(saved), "");
  assert.equal(describeStep(saved), "Output Lut · No LUT · Node on");
  const unchosen = { ...defaults("lut"), node: "Output Lut" };
  assert.equal(stepProblem(unchosen), "Choose a LUT");
  const older = { kind: "lut" as const, level: "auto", group: "", layer: 1, node: "Output Lut", index: 0, lut: "A.cube" };
  const opened = validateMacro(macro("o", "O", [older]), true).steps[0];
  assert.equal(opened.removeLut, false);
  assert.equal(opened.nodeOn, false);
  assert.equal(describeStep(opened), "Output Lut · A.cube");
});

test("Change settings holds every project and timeline setting, and the four older steps open as it", () => {
  const step: Step = {
    ...defaults("settings"), width: 3840, height: 2160, outputProfile: "Rec.2100 HLG",
    extras: [{ key: "timelineWorkingLuminanceMode", value: "HDR 1000" }],
  };
  assert.deepEqual(validateMacro(macro("s", "S", [step]), true).steps, [step]);
  assert.equal(describeStep(step), "Active timeline · UHD 3840 × 2160 · Output Rec.2100 HLG · Working luminance mode HDR 1000");
  assert.throws(() => validateMacro(macro("s", "S", [{ ...step, height: 0 }])), /width and a height/);
  assert.throws(() => validateMacro(macro("s", "S", [{ ...step, scope: "project", extras: [{ key: "acesVersion", value: "aces_2.0" }] }])), /unavailable/);
  assert.throws(() => validateMacro(macro("s", "S", [{ ...step, extras: [step.extras[0], step.extras[0]] }])), /unavailable/);
  assert.throws(() => validateMacro(macro("s", "S", [{ ...step, scope: "project", inherit: true }])), /Only a timeline/);
  assert.throws(() => validateMacro(macro("s", "S", [defaults("settings")]), true), /at least one setting/);
  assert.deepEqual(validateMacro(macro("s", "S", [defaults("settings")])).steps, [defaults("settings")]);
  const back = validateMacro(macro("s", "S", [{ ...step, timelineName: "29.97", inherit: true }]), true).steps[0];
  assert.deepEqual([back.inherit, back.width, back.extras], [true, 0, []]);
  assert.equal(describeStep(back), "Timeline 29.97 · Back to project settings");

  assert.deepEqual(toSettings({ ...defaults("resolution"), timelineName: "29.97", width: 1920, height: 1080 }), { ...defaults("settings"), timelineName: "29.97", width: 1920, height: 1080 });
  assert.deepEqual(toSettings({ ...defaults("colorSpaces"), outputProfile: "custom", outputGamut: "P3-D65", outputGamma: "Gamma 2.2" }),
    { ...defaults("settings"), outputProfile: "custom", outputGamut: "P3-D65", outputGamma: "Gamma 2.2" });
  assert.equal(toSettings({ ...defaults("color"), key: "colorScienceMode", value: "acescct" }).science, "acescct");
  assert.deepEqual(toSettings({ ...defaults("color"), scope: "project", key: "colorSpaceInputGamma", value: "Sony S-Log3" }).extras, [{ key: "colorSpaceInputGamma", value: "Sony S-Log3" }]);
  assert.equal(toSettings(defaults("inherit")).inherit, true);
  const node = defaults("switch");
  assert.equal(toSettings(node), node);
  // Every converted step is one the model and the helper accept.
  for (const old of [{ ...defaults("resolution"), width: 1920, height: 1080 }, { ...defaults("colorSpaces"), outputProfile: "Rec.709-A" }, defaults("color"), defaults("inherit")])
    validateMacro(macro("s", "S", [toSettings(old as Step)]), true);
});

test("a Switch node key is lit while its node is On and follows a switch made by hand in Resolve", async (t) => {
  const h = await nodeKeys(t, macro("bake", "BAKE", [bake()]), macro("709", "709", [{ ...defaults("lut"), node: "Look", lut: "709.cube" }]));
  h.nodes.set("BAKE", true);
  await h.instance.subscribeFeedback!([key("bake"), key("709")], h.execution());
  // Shown at once without a reading, then from Resolve; the label stays the macro's name.
  assert.deepEqual(object(h.feedback[0]).state, "unavailable");
  await settle();
  assert.deepEqual(keys(h, "bake", "709"), [["BAKE", "active", false], ["709", "inactive", false]]);
  // Only the macro that switches a node is read, and nothing is run.
  assert.deepEqual(h.calls.map((c) => [c.methodId, c.value.macros?.map((m: any) => m.id)]), [["nodeStates", ["bake"]]]);
  h.nodes.set("BAKE", false); // someone switches it off in Resolve
  t.mock.timers.tick(1499);
  await settle();
  assert.equal(reads(h), 1);
  t.mock.timers.tick(1);
  await settle();
  assert.deepEqual(keys(h, "bake"), [["BAKE", "inactive", false]]);
  h.nodes.set("BAKE", true);
  t.mock.timers.tick(1500);
  await settle();
  assert.deepEqual(keys(h, "bake"), [["BAKE", "active", false]]);
  // An unchanged reading publishes nothing new.
  const shown = h.feedback.length;
  t.mock.timers.tick(1500);
  await settle();
  assert.equal(h.feedback.length, shown);
  assert.ok(h.calls.every((c) => c.methodId === "nodeStates"));
});

test("a press still toggles, and the key shows the run's readback before the next poll", async (t) => {
  const h = await nodeKeys(t, macro("bake", "BAKE", [bake()]), macro("on", "BAKE ON", [bake("on")]));
  h.nodes.set("BAKE", true);
  await h.instance.subscribeFeedback!([key("bake"), key("on")], h.execution());
  await settle();
  assert.deepEqual(keys(h, "bake", "on"), [["BAKE", "active", false], ["BAKE ON", "active", false]]);
  const release = h.hold(); // the read that follows the press waits
  const result = await press(h, "bake");
  assert.equal(result.status, "success");
  assert.equal(h.nodes.get("BAKE"), false);
  // The pressed key is already showing Off; no timer has run.
  assert.deepEqual(keys(h, "bake"), [["BAKE", "inactive", false]]);
  assert.ok(!("feedback" in object(object(h.states.at(-1)).values).last));
  release();
  await settle();
  // The read started right after the press brings the other key on the same node along.
  assert.deepEqual(keys(h, "bake", "on"), [["BAKE", "inactive", false], ["BAKE ON", "inactive", false]]);
  assert.deepEqual(h.calls.map((c) => c.methodId), ["nodeStates", "run", "nodeStates"]);
  await press(h, "bake");
  assert.deepEqual(keys(h, "bake"), [["BAKE", "active", false]]);
  assert.equal(h.nodes.get("BAKE"), true);
});

test("a reading begun before a press never replaces the press's own readback", async (t) => {
  const h = await nodeKeys(t, macro("bake", "BAKE", [bake()]));
  h.nodes.set("BAKE", true);
  const release = h.hold();
  await h.instance.subscribeFeedback!([key("bake")], h.execution()); // reads On, held
  await settle();
  await press(h, "bake");
  assert.deepEqual(keys(h, "bake"), [["BAKE", "inactive", false]]);
  release(); // the old reading (On) arrives late and is dropped; the new one agrees with the press
  await settle();
  assert.deepEqual(keys(h, "bake"), [["BAKE", "inactive", false]]);
  assert.ok(!h.feedback.slice(1).some((f) => object(f).state === "active"));
  assert.equal(reads(h), 2);
});

test("a key is unavailable while Resolve or its node can't be read, and comes back when it can", async (t) => {
  const h = await nodeKeys(t, macro("bake", "BAKE", [bake()]), macro("gone", "Gone", [bake("toggle", "Gone")]));
  h.nodes.set("BAKE", false);
  h.closeResolve();
  await h.instance.subscribeFeedback!([key("bake"), key("gone")], h.execution());
  await settle();
  assert.deepEqual(keys(h, "bake", "gone"), [["BAKE", "unavailable", true], ["Gone", "unavailable", true]]);
  assert.match(object(object(h.states.at(-1)).values).nodes.bake.message, /External scripting/);
  const fixed = fixture(); // a new instance with Resolve open
  t.after(() => fixed.instance.dispose());
  await fixed.instance.start();
  await fixed.page("save", { macro: macro("bake", "BAKE", [bake()]) });
  await fixed.page("save", { macro: macro("gone", "Gone", [bake("toggle", "Gone")]) });
  fixed.nodes.set("BAKE", false);
  await fixed.instance.subscribeFeedback!([key("bake"), key("gone")], fixed.execution());
  await settle();
  assert.deepEqual(keys(fixed, "bake", "gone"), [["BAKE", "inactive", false], ["Gone", "unavailable", true]]);
  fixed.nodes.set("Gone", true); // the node is added in Resolve
  t.mock.timers.tick(1500);
  await settle();
  assert.deepEqual(keys(fixed, "gone"), [["Gone", "active", false]]);
});

test("a key added while a reading is under way is read straight after it", async (t) => {
  const h = await nodeKeys(t, macro("bake", "BAKE", [bake()]), macro("grain", "Grain", [bake("toggle", "Grain")]));
  h.nodes.set("BAKE", true).set("Grain", false);
  const release = h.hold();
  await h.instance.subscribeFeedback!([key("bake")], h.execution());
  await settle();
  await h.instance.subscribeFeedback!([key("bake"), key("grain")], h.execution());
  release();
  await settle();
  assert.deepEqual(keys(h, "bake", "grain"), [["BAKE", "active", false], ["Grain", "inactive", false]]);
  assert.deepEqual(h.calls.map((c) => c.value.macros.map((m: any) => m.id)), [["bake"], ["bake", "grain"]]);
});

test("a macro with several Switch node steps is lit only when every node is in its step's state", async (t) => {
  const steps = [bake("toggle", "BAKE"), bake("off", "Grain"), { ...defaults("lut"), node: "Look", lut: "709.cube" }];
  const h = await nodeKeys(t, macro("show", "Show", steps));
  h.nodes.set("BAKE", true).set("Grain", false);
  await h.instance.subscribeFeedback!([key("show")], h.execution());
  await settle();
  assert.deepEqual(keys(h, "show"), [["Show", "active", false]]);
  // Only the Switch node steps are sent to be read.
  assert.deepEqual(h.calls[0].value.macros[0].steps.map((s: any) => s.node), ["BAKE", "Grain"]);
  h.nodes.set("Grain", true);
  t.mock.timers.tick(1500);
  await settle();
  assert.deepEqual(keys(h, "show"), [["Show", "inactive", false]]);
  h.nodes.delete("Grain");
  t.mock.timers.tick(1500);
  await settle();
  assert.deepEqual(keys(h, "show"), [["Show", "unavailable", true]]);
});

test("editing a key's switch steps reads the new node at once, and polling stops with the last node key", async (t) => {
  const h = await nodeKeys(t, macro("bake", "BAKE", [bake()]));
  h.nodes.set("BAKE", true).set("Grain", false);
  await h.instance.subscribeFeedback!([key("bake")], h.execution());
  await settle();
  assert.deepEqual(keys(h, "bake"), [["BAKE", "active", false]]);
  await h.page("save", { macro: macro("bake", "BAKE", [bake("toggle", "Grain")]) });
  assert.deepEqual(keys(h, "bake"), [["BAKE", "unavailable", true]]); // not the old node's state
  await settle();
  assert.deepEqual(keys(h, "bake"), [["BAKE", "inactive", false]]);
  // Renaming changes the label and needs no reading.
  const before = reads(h);
  await h.page("save", { macro: macro("bake", "Grain", [bake("toggle", "Grain")]) });
  assert.deepEqual(keys(h, "bake"), [["Grain", "inactive", false]]);
  await settle();
  assert.equal(reads(h), before);
  // A macro with no Switch node step goes back to showing its last run, and nothing is polled.
  await h.page("save", { macro: macro("bake", "Grain", [{ ...defaults("lut"), node: "Look", lut: "709.cube" }]) });
  assert.deepEqual(keys(h, "bake"), [["Grain", "inactive", false]]);
  t.mock.timers.tick(1500);
  await settle();
  t.mock.timers.tick(1500);
  await settle();
  const after = reads(h);
  t.mock.timers.tick(15000);
  await settle();
  assert.equal(reads(h), after);
});

test("Switch node keys light On and Off from their own Feedback cell; clip layer and empty rows have neither", () => {
  const matrix = manifest.matrix!;
  assert.equal(matrixTriggerFieldId(matrix), "module.feedbackColor");
  const ids = (macroId: string) => matrixTriggersFor(matrix.triggers, { "module.macro": macroId }).map((t) => [t.id, t.label, t.part, t.color, t.group?.label]);
  // On and Off look different by default, in one group, on the key's background.
  assert.deepEqual(ids("a182726203b5b563c31fb57a5d70728e"), [
    ["node-on", "On", "background", "#1FA34A", "Node"],
    ["node-off", "Off", "background", "#C62828", "Node"],
  ]);
  assert.deepEqual(ids("clip-layer:IDT"), []);
  // A row with no macro has nothing to show, so it has no On or Off to change either.
  assert.deepEqual(ids(""), []);
  assert.deepEqual(matrixTriggersFor(matrix.triggers, { "module.macro": null }), []);
  for (const feature of ["module-feedback-triggers-v1", "module-feedback-trigger-conditions-v1", "module-feedback-trigger-groups-v1"])
    assert.ok(manifest.host.requiredFeatures?.includes(feature), feature);
  // The page draws no button of its own and offers Undo for a removed step: it needs a Hubble that does both.
  for (const feature of ["module-buttons-v1", "module-page-toast-undo-v1"]) assert.ok(manifest.host.requiredFeatures?.includes(feature), feature);
  // A key saved before the cell existed takes its default, which is not required, so it still runs.
  const cell = matrix.fields.find((f) => f.id === "module.feedbackColor")!;
  assert.equal(cell.type, "color");
  assert.ok(!cell.required);
});

test("a press shows its new state on every key on the node before Resolve answers, and the readback confirms it", async (t) => {
  const h = await nodeKeys(t, macro("bake", "BAKE", [bake()]), macro("on", "BAKE ON", [bake("on")]), macro("grain", "Grain", [bake("toggle", "Grain")]));
  h.nodes.set("BAKE", true).set("Grain", false);
  await h.instance.subscribeFeedback!([key("bake"), key("on"), key("grain")], h.execution());
  await settle();
  assert.deepEqual(lights(h, "bake", "on", "grain"), [["node-on"], ["node-on"], ["node-off"]]);
  const from = h.feedback.length;
  const release = h.holdRun(); // Resolve hasn't answered yet
  const pressing = press(h, "bake");
  // Shown in the same turn as the press: both keys on BAKE go Off, Grain's key is left alone.
  assert.equal(h.nodes.get("BAKE"), true);
  assert.deepEqual(keys(h, "bake", "on", "grain"), [["BAKE", "inactive", false], ["BAKE ON", "inactive", false], ["Grain", "inactive", false]]);
  assert.deepEqual(lights(h, "bake", "on"), [["node-off"], ["node-off"]]);
  await settle();
  assert.deepEqual(keys(h, "bake"), [["BAKE", "inactive", false]]);
  release();
  assert.equal((await pressing).status, "success");
  assert.equal(h.nodes.get("BAKE"), false);
  await settle();
  // From the press to the read that follows it, neither key showed anything but Off.
  assert.deepEqual([...new Set(shown(h, "bake", from))], ["inactive"]);
  assert.deepEqual([...new Set(shown(h, "on", from))], ["inactive"]);
  assert.deepEqual(h.calls.map((c) => c.methodId), ["nodeStates", "run", "nodeStates"]);
  // A node switched by hand just before a press: the press toggles what Resolve has, and the readback wins.
  h.nodes.set("BAKE", true);
  const again = h.holdRun();
  const second = press(h, "bake");
  assert.deepEqual(keys(h, "bake", "on"), [["BAKE", "active", false], ["BAKE ON", "active", false]]); // shown from Off
  again();
  await second;
  assert.equal(h.nodes.get("BAKE"), false);
  assert.deepEqual(keys(h, "bake", "on"), [["BAKE", "inactive", false], ["BAKE ON", "inactive", false]]);
});

test("a press that fails or is refused puts its keys back to what Resolve has", async (t) => {
  const h = await nodeKeys(t, macro("bake", "BAKE", [bake()]), macro("on", "BAKE ON", [bake("on")]), macro("gone", "Gone", [bake("on", "BAKE"), bake("toggle", "Gone")]));
  h.nodes.set("BAKE", true);
  await h.instance.subscribeFeedback!([key("bake"), key("on"), key("gone")], h.execution());
  await settle();
  // The helper process fails: the keys go back at once, and Resolve is read again.
  h.failRun("Resolve’s scripting process exited without completing the request.");
  const release = h.holdRun();
  const pressing = press(h, "bake");
  assert.deepEqual(keys(h, "bake", "on"), [["BAKE", "inactive", false], ["BAKE ON", "inactive", false]]);
  release();
  const failed = await pressing;
  assert.equal(failed.status, "failure");
  assert.deepEqual(keys(h, "bake", "on"), [["BAKE", "active", false], ["BAKE ON", "active", false]]);
  await settle();
  assert.deepEqual(keys(h, "bake", "on"), [["BAKE", "active", false], ["BAKE ON", "active", false]]);
  assert.equal(h.calls.at(-1).methodId, "nodeStates");
  h.failRun(undefined);
  // A second press while one is running is refused before anything is shown.
  const hold = h.holdRun();
  const first = press(h, "bake");
  const shownBefore = h.feedback.length;
  const refused = await press(h, "on");
  assert.equal(refused.status, "failure");
  assert.match(String(object(refused).message), /already executing/);
  assert.equal(h.feedback.length, shownBefore);
  hold();
  await first;
  await settle();
  assert.deepEqual(keys(h, "bake", "on"), [["BAKE", "inactive", false], ["BAKE ON", "inactive", false]]);
  // An unfinished macro is refused without touching Resolve, and its keys go back.
  await h.page("save", { macro: macro("on", "BAKE ON", [bake("on"), { ...defaults("lut"), node: "Look", lut: "" }]) });
  await settle();
  const runs = h.calls.filter((c) => c.methodId === "run").length;
  assert.equal((await press(h, "on")).status, "failure");
  assert.equal(h.calls.filter((c) => c.methodId === "run").length, runs);
  assert.deepEqual(keys(h, "bake", "on"), [["BAKE", "inactive", false], ["BAKE ON", "inactive", false]]);
});

test("a press that finds its node somewhere else leaves the other keys as they were read", async (t) => {
  const h = await nodeKeys(t, macro("bake", "BAKE", [bake()]), macro("on", "BAKE ON", [bake("on")]));
  h.nodes.set("BAKE", true);
  await h.instance.subscribeFeedback!([key("bake"), key("on")], h.execution());
  await settle();
  h.pressOn("clip:"); // the current clip changed since the read: the press switches that clip's BAKE
  const pressing = press(h, "bake");
  assert.deepEqual(keys(h, "bake", "on"), [["BAKE", "inactive", false], ["BAKE ON", "inactive", false]]);
  await pressing;
  // The readback is for another node, so BAKE ON goes back to what was read for its own.
  assert.deepEqual(keys(h, "bake", "on"), [["BAKE", "inactive", false], ["BAKE ON", "active", false]]);
});

test("a press that Resolve answers with a failure shows the nodes it did switch", async (t) => {
  const failing = [bake("off"), { ...defaults("lut"), node: "NO", lut: "X.cube" }];
  const h = await nodeKeys(t, macro("bake", "BAKE", [bake()]), macro("fail", "Fail", failing));
  h.nodes.set("BAKE", true);
  await h.instance.subscribeFeedback!([key("bake"), key("fail")], h.execution());
  await settle();
  assert.deepEqual(keys(h, "bake", "fail"), [["BAKE", "active", false], ["Fail", "inactive", false]]);
  const result = await press(h, "fail");
  assert.equal(result.status, "failure");
  // BAKE was switched Off before the LUT step failed: the readback says so, on both keys.
  assert.equal(h.nodes.get("BAKE"), false);
  assert.deepEqual(keys(h, "bake", "fail"), [["BAKE", "inactive", false], ["Fail", "active", false]]);
  assert.deepEqual(lights(h, "bake", "fail"), [["node-off"], ["node-on"]]);
});

test("the read after a press, a subscription or an edit isn't ended with the request it follows", async (t) => {
  const h = await nodeKeys(t, macro("bake", "BAKE", [bake()]), macro("on", "BAKE ON", [bake("on")]));
  h.nodes.set("BAKE", true);
  let release = h.hold();
  await asHost(() => h.instance.subscribeFeedback!([key("bake"), key("on")], h.execution()));
  release();
  await settle();
  assert.deepEqual(keys(h, "bake", "on"), [["BAKE", "active", false], ["BAKE ON", "active", false]]);
  const from = h.feedback.length;
  release = h.hold(); // the read that follows the press is still going when the press returns
  assert.equal((await press(h, "bake")).status, "success");
  await settle();
  release();
  await settle();
  assert.deepEqual(keys(h, "bake", "on"), [["BAKE", "inactive", false], ["BAKE ON", "inactive", false]]);
  assert.ok(!shown(h, "bake", from).includes("unavailable"));
  assert.ok(!shown(h, "on", from).includes("unavailable"));
  // Editing a key's node reads it again, and that read outlives the save too.
  h.nodes.set("Grain", true);
  release = h.hold();
  await asHost(() => h.page("save", { macro: macro("on", "BAKE ON", [bake("on", "Grain")]) }));
  release();
  await settle();
  assert.deepEqual(keys(h, "on"), [["BAKE ON", "active", false]]);
});
