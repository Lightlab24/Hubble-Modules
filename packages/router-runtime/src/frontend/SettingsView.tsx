import { useEffect, useMemo, useRef, useState } from "react";
import {
  MODULE_SETTINGS_NOT_READ_MESSAGE,
  type createModuleFrontendClient,
} from "@hubble/module-sdk/frontend";
import {
  ButtonMatrixSettings,
  type ButtonMatrixSettingsBridge,
} from "./ButtonMatrixSettings.js";
import { SettingSwitch } from "./SettingSwitch.js";
import { KitSegmented } from "./kit-controls.js";
import { pinnedStrip } from "./pinned-strip.js";
import { failureReason, sentence, showUndo } from "./failure-toast.js";
import {
  connectionPresentationStatus,
  type ConnectionView,
} from "./connection-view.js";
import {
  addressOf,
  changeSummary,
  checkWithModuleRules,
  connectionModel,
  draftFrom,
  stage,
  type ConnectionField,
  type SavedSettings,
  type SettingValue,
} from "./connection-settings.js";
import "./settings-view.css";

type ModuleFrontendClient = ReturnType<typeof createModuleFrontendClient>;

/** The host feature the Connection side needs: read, save and Module Connections. */
export const CONNECTION_SETTINGS_FEATURE =
  "module-frontend-connection-settings-v1";

/**
 * What the Settings tab needs of the page's connection to Hubble: the page commands the Button
 * Matrix settings use, and Hubble's own settings read and save. The client
 * `connectModuleFrontend` gives the page has all of it; pass it as it is.
 */
export type SettingsViewBridge = ButtonMatrixSettingsBridge &
  Partial<
    Pick<
      ModuleFrontendClient,
      | "readSettings"
      | "saveSettings"
      | "openConnections"
      | "hostFeatures"
      | "onRestart"
    >
  >;

export interface SettingsViewProps {
  /** The page's connection to Hubble, as `connectModuleFrontend` gave it. */
  readonly bridge: SettingsViewBridge;
  /**
   * The router connection as the page last heard it: its name for the last line, its type for
   * which settings it has, its status for Reconnecting, and the sizes the router reports.
   */
  readonly connection: ConnectionView;
  /** The Router page's own Automatic Take (`router-view`), not the Button Matrix's. */
  readonly automaticTake: boolean;
  /** Called at once with the new value; the caller shows it and saves it behind. */
  readonly onAutomaticTakeChange: (enabled: boolean) => void;
  /** Changes when the page learns that routing groups changed (the poll's group revision). */
  readonly groupsRevision?: string;
  /** Opens the Names tab on its Levels sheet. Without it there is no Name levels button. */
  readonly onNameLevels?: () => void;
  /** Hubble's fading failure toast. */
  readonly failed: (message: string) => void;
}

/**
 * The Router page's Settings tab, on one plane in two sides split by what a change does. Left,
 * Connection: what reconnects the router, staged as Not sent until "Save and reconnect", which
 * saves through Hubble's own settings save (Module Connections' checks, its restart) for this
 * connection alone. Right, Routing and keys: what saves at once, as it always has. Mount it in
 * the Settings tab's body; its last line pins to the bottom of `.router-view` like the other tabs'.
 */
export function SettingsView({
  bridge,
  connection,
  automaticTake,
  onAutomaticTakeChange,
  groupsRevision,
  onNameLevels,
  failed,
}: SettingsViewProps): React.JSX.Element {
  return (
    <div className="router-settings">
      <ConnectionSide
        bridge={bridge}
        connection={connection}
        onNameLevels={onNameLevels}
      />
      <section
        className="router-settings-side router-settings-routing"
        aria-labelledby="router-settings-routing-heading"
      >
        <header className="router-settings-heading">
          <h2 id="router-settings-routing-heading">Routing and keys</h2>
          <span>Saves at once</span>
        </header>
        <div className="router-settings-setting">
          <SettingSwitch
            label="Automatic Take on this page"
            checked={automaticTake}
            onChange={onAutomaticTakeChange}
          />
          <span data-hubble-field-hint>
            Route each pick on the Routes tab at once instead of staging it for
            Take. Button Matrix groups keep their own setting below.
          </span>
        </div>
        <ButtonMatrixSettings
          bridge={bridge}
          failed={failed}
          {...(groupsRevision === undefined
            ? {}
            : { revision: groupsRevision })}
        />
      </section>
    </div>
  );
}

type Load =
  | { readonly kind: "reading" }
  | { readonly kind: "ready"; readonly saved: SavedSettings }
  | { readonly kind: "failed"; readonly reason: string }
  /** An older Hubble: the values the module runs with, to read; Module Connections sets them. */
  | { readonly kind: "unsupported" };

/** What the connection runs with now, from the page's own view of it, for an older Hubble. */
function runningSettings(connection: ConnectionView): SavedSettings {
  const view = connection as ConnectionView & Record<string, unknown>;
  const values: Record<string, SettingValue> = {};
  for (const id of [
    "simulated",
    "host",
    "port",
    "sourceLimit",
    "destinationLimit",
    "levels",
    "levelSystem",
    "requestTimeoutMs",
    "reconnectDelayMs",
  ]) {
    const value = view[id];
    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean" ||
      value === null
    )
      values[id] = value;
  }
  return values;
}

function ConnectionSide({
  bridge,
  connection,
  onNameLevels,
}: {
  readonly bridge: SettingsViewBridge;
  readonly connection: ConnectionView;
  readonly onNameLevels: (() => void) | undefined;
}): React.JSX.Element {
  const model = useMemo(
    () => connectionModel(connection.type),
    [connection.type],
  );
  const supported = canSetConnection(bridge);
  const [load, setLoad] = useState<Load>(
    supported ? { kind: "reading" } : { kind: "unsupported" },
  );
  const [draft, setDraft] = useState<Record<string, string | boolean>>({});
  /** Boxes left, or tried with Enter or Save: their reasons show. */
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [saveFailure, setSaveFailure] = useState<{
    readonly reason: string;
    readonly to: string;
    /** Try again: the save, or the Undo, that was refused. */
    readonly retry: () => void;
  } | null>(null);
  /**
   * The last Save and reconnect (or its Undo) that Hubble took: where the router is going, and
   * whether the module has come back since. The last line reads it back until the next edit.
   */
  const [reconnect, setReconnect] = useState<{
    readonly to: string;
    /** What was saved: the connection runs with these once the new run is up. */
    readonly values: Readonly<Record<string, SettingValue>>;
    readonly restarted: boolean;
  } | null>(null);
  const [reading, setReading] = useState(0);
  // The page stays open while the module restarts: read what is saved again from the new run,
  // keeping what is typed.
  useEffect(() => {
    if (!supported) return;
    try {
      return bridge.onRestart?.(() => {
        setReconnect((current) =>
          current ? { ...current, restarted: true } : current,
        );
        setReading((count) => count + 1);
      });
    } catch {
      return undefined;
    }
  }, [bridge, supported]);
  useEffect(() => {
    if (!supported) return;
    let live = true;
    setLoad((current) =>
      current.kind === "ready" ? current : { kind: "reading" },
    );
    let again: ReturnType<typeof setTimeout> | undefined;
    const read = () =>
      bridge.readSettings!().then(
        (values) => {
          if (live) setLoad({ kind: "ready", saved: values as SavedSettings });
        },
        (error: unknown) => {
          if (!live) return;
          // Hubble has not read the connection's settings yet: that passes, so the boxes stay
          // as loading and the page asks again.
          if (failureReason(error) === MODULE_SETTINGS_NOT_READ_MESSAGE)
            again = setTimeout(() => void read(), 500);
          else setLoad({ kind: "failed", reason: failureReason(error) });
        },
      );
    void read();
    return () => {
      live = false;
      clearTimeout(again);
    };
  }, [bridge, supported, reading]);

  const saved: SavedSettings =
    load.kind === "ready"
      ? load.saved
      : load.kind === "unsupported"
        ? runningSettings(connection)
        : {};
  const editable = load.kind === "ready";
  const staged = useMemo(
    () => stage(model, saved, draft),
    [model, saved, draft],
  );
  const shownDraft = useMemo(() => draftFrom(model, saved), [model, saved]);
  const value = (id: string) => draft[id] ?? shownDraft[id] ?? "";
  const changed = (id: string) =>
    draft[id] !== undefined && draft[id] !== shownDraft[id];
  const changeCount = Object.keys(staged.changes).length;
  const errorIds = Object.keys(staged.errors);
  const pending = changeCount > 0 || errorIds.length > 0;
  const simulated = value("simulated") === true;
  const name = connection.name;

  const root = useRef<HTMLElement | null>(null);
  const focusField = (id: string) => {
    root.current
      ?.querySelector<HTMLElement>(`[data-hubble-key="connection-${id}"]`)
      ?.focus();
  };
  const edit = (id: string, next: string | boolean) => {
    setDraft((current) => ({ ...current, [id]: next }));
    setSaveFailure(null);
    setReconnect(null);
  };
  const discard = () => {
    setDraft({});
    setShown(new Set());
    setSaveFailure(null);
  };
  /**
   * Undo of a Save and reconnect: the settings it changed go back to what they were, and the
   * module restarts once more. What is typed meanwhile stays typed.
   */
  const putBack = async (previous: Record<string, SettingValue>) => {
    const to = addressOf({ ...saved, ...previous });
    setSaving(true);
    try {
      await bridge.saveSettings!(previous);
      setLoad((current) =>
        current.kind === "ready"
          ? { kind: "ready", saved: { ...current.saved, ...previous } }
          : current,
      );
      setSaveFailure(null);
      setReconnect({ to, values: previous, restarted: false });
    } catch (error) {
      setSaveFailure({
        reason: failureReason(error),
        to,
        retry: () => void putBack(previous),
      });
    } finally {
      setSaving(false);
    }
  };
  const save = async () => {
    if (!editable || saving) return;
    if (errorIds.length > 0) {
      // Nothing is sent while a box is wrong: say why beside each, and go to the first.
      setShown(new Set([...shown, ...errorIds]));
      const first = model.declared.find(({ id }) => errorIds.includes(id));
      if (first) focusField(first.id);
      return;
    }
    if (changeCount === 0) return;
    const changes = staged.changes;
    const to = addressOf({ ...saved, ...changes });
    try {
      checkWithModuleRules(model, saved, changes);
    } catch (error) {
      setSaveFailure({ reason: failureReason(error), to, retry: retrySave });
      return;
    }
    // The failure notice, if any, stays until this try is answered, so its Try again keeps focus.
    setSaving(true);
    const sent = draft;
    try {
      await bridge.saveSettings!(changes);
      // Saved: Hubble restarts the module with these, which reconnects the router. The boxes
      // now show what is saved; a box typed into while the save was on its way keeps its words.
      setLoad({ kind: "ready", saved: { ...saved, ...changes } });
      setDraft((current) =>
        Object.fromEntries(
          Object.entries(current).filter(([id, text]) => sent[id] !== text),
        ),
      );
      setShown(new Set());
      setSaveFailure(null);
      setReconnect({ to, values: changes, restarted: false });
      // What was just done, with Undo (and ⌘Z while it shows): the settings it changed go back.
      const previous: Record<string, SettingValue> = {};
      for (const id of Object.keys(changes))
        if (saved[id] !== undefined) previous[id] = saved[id];
      if (Object.keys(previous).length > 0)
        showUndo(
          `${name} saved · ${changeSummary(model, changes, saved)}`,
          () => void putBack(previous),
        );
    } catch (error) {
      // Refused: every box keeps what was typed, and the notice names where it was going.
      setSaveFailure({ reason: failureReason(error), to, retry: retrySave });
    } finally {
      setSaving(false);
    }
  };
  const retrySave = () => void save();

  const status = connectionPresentationStatus(connection.status);
  // Where the connection is going: what is saved, which Hubble restarts the module with.
  const runningAddress = addressOf(
    load.kind === "ready" ? saved : runningSettings(connection),
  );
  const summary = changeSummary(model, staged.changes, saved);
  const stripText = !editable
    ? load.kind === "unsupported"
      ? `${name} · set in Module Connections`
      : ""
    : errorIds.length > 0
      ? `${name} · ${String(errorIds.length)} ${errorIds.length === 1 ? "setting needs" : "settings need"} fixing before saving`
      : changeCount === 0
        ? reconnect === null
          ? `${name} · no connection changes`
          : reconnect.restarted &&
              connection.status === "connected" &&
              runsWith(connection, reconnect.values)
            ? `${name} · saved · connected to ${reconnect.to}`
            : `${name} · saved · reconnecting to ${reconnect.to}`
        : `${name} · ${summary} · control stops until it reconnects`;

  const field = (item: ConnectionField) => {
    if (!staged.visible.has(item.id)) return null;
    const reason = shown.has(item.id) ? staged.errors[item.id] : undefined;
    const errorId = `connection-${item.id}-error`;
    const hint = fieldHint(item, connection, model.portHint);
    if (item.field.type === "choice")
      return (
        <label
          key={item.id}
          data-hubble-field-row
          className="router-settings-field"
        >
          <span data-hubble-field-label>{item.label}</span>
          <span data-hubble-field-box>
            <select
              data-hubble-field
              data-hubble-key={`connection-${item.id}`}
              data-changed={changed(item.id) ? "" : undefined}
              disabled={!editable}
              value={String(value(item.id))}
              onChange={(event) => edit(item.id, event.currentTarget.value)}
            >
              {item.field.choices.map((choice) => (
                <option key={choice.id} value={choice.id}>
                  {choice.label}
                </option>
              ))}
            </select>
          </span>
          {hint ? <span data-hubble-field-hint>{hint}</span> : null}
        </label>
      );
    const blank =
      item.field.type === "number" && item.field.blank
        ? item.field.blank.label
        : undefined;
    return (
      <div key={item.id} className="router-settings-field" data-field={item.id}>
        <label data-hubble-field-row>
          <span data-hubble-field-label>{item.label}</span>
          <span data-hubble-field-box>
            <input
              data-hubble-field
              data-hubble-key={`connection-${item.id}`}
              data-changed={changed(item.id) ? "" : undefined}
              type="text"
              inputMode={item.field.type === "number" ? "numeric" : "text"}
              autoComplete="off"
              spellCheck={false}
              placeholder={blank}
              readOnly={!editable}
              aria-invalid={reason ? "true" : undefined}
              value={String(value(item.id))}
              onChange={(event) => edit(item.id, event.currentTarget.value)}
              onBlur={() => {
                if (!shown.has(item.id) && changed(item.id))
                  setShown(new Set([...shown, item.id]));
              }}
              onKeyDown={(event) => {
                // Enter checks this box and stays in it; it never saves the tab.
                if (event.key !== "Enter") return;
                event.preventDefault();
                setShown(new Set([...shown, item.id]));
              }}
            />
          </span>
          {hint ? <span data-hubble-field-hint>{hint}</span> : null}
          <span data-hubble-field-error id={errorId} hidden={!reason}>
            {reason}
          </span>
        </label>
        {item.id === "levels" && onNameLevels ? (
          <button
            type="button"
            data-hubble-button="quiet"
            data-hubble-key="connection-name-levels"
            className="router-settings-inline-button"
            onClick={onNameLevels}
          >
            Name levels
          </button>
        ) : null}
      </div>
    );
  };
  const group = (kind: ConnectionField["group"]) => {
    const items = model.fields.filter((item) => item.group === kind);
    const drawn = items.map(field).filter(Boolean);
    if (drawn.length === 0) return null;
    return (
      <div className="router-settings-fields" data-group={kind}>
        {drawn}
      </div>
    );
  };

  return (
    <>
      <section
        ref={root}
        className="router-settings-side router-settings-connection"
        aria-labelledby="router-settings-connection-heading"
      >
        <header className="router-settings-heading">
          <h2 id="router-settings-connection-heading">Connection</h2>
          <span>Reconnects the router · waits for Save and reconnect</span>
        </header>
        {load.kind === "unsupported" ? (
          <div data-hubble-notice role="status">
            <strong data-hubble-notice-title>
              Set in Module Connections on this Hubble
            </strong>
            <p data-hubble-notice-body>
              This is what {name} runs with. A newer Hubble sets it here too.
            </p>
          </div>
        ) : load.kind === "failed" ? (
          <div data-hubble-notice data-tone="failure" role="status">
            <strong data-hubble-notice-title>
              The connection settings were not read
            </strong>
            <p data-hubble-notice-body>{sentence(load.reason)}</p>
            <div data-hubble-notice-actions>
              <button
                type="button"
                data-hubble-button="other"
                data-hubble-key="connection-read-again"
                onClick={() => setReading((count) => count + 1)}
              >
                Try again
              </button>
            </div>
          </div>
        ) : saveFailure ? (
          <div data-hubble-notice data-tone="failure" role="status">
            <strong data-hubble-notice-title>
              {name} was not moved to {saveFailure.to}
            </strong>
            <p data-hubble-notice-body>
              {sentence(saveFailure.reason)} Nothing was saved, and your changes
              are still here. {name} stays on {runningAddress}.
            </p>
            <div data-hubble-notice-actions>
              <button
                type="button"
                data-hubble-button="other"
                data-hubble-key="connection-save-again"
                data-busy-verb="Saving"
                aria-busy={saving ? "true" : undefined}
                onClick={saveFailure.retry}
              >
                Try again
              </button>
            </div>
          </div>
        ) : status === "reconnecting" && !simulated && editable ? (
          <div data-hubble-notice data-tone="attention" role="status">
            <strong data-hubble-notice-title>
              Waiting for {name} at {runningAddress}
            </strong>
            <p data-hubble-notice-body>
              Control stops until it reconnects. If the address is wrong, change
              it here.
            </p>
          </div>
        ) : null}
        <div className="router-settings-connect">
          <div
            className="router-settings-connect-control"
            data-tour-target="connect-mode"
          >
            {editable ? (
              <KitSegmented<"router" | "simulator">
                label="Connect to"
                value={simulated ? "simulator" : "router"}
                options={[
                  { id: "router", label: "Router" },
                  { id: "simulator", label: "Simulator" },
                ]}
                onChange={(next) => edit("simulated", next === "simulator")}
              />
            ) : (
              <span data-hubble-strip-text>
                Connect to {simulated ? "the simulator" : "the router"}
              </span>
            )}
          </div>
          {changed("simulated") ? (
            <span data-hubble-tag data-tone="not-sent">
              Not sent
            </span>
          ) : null}
        </div>
        <p className="router-settings-note">
          {simulated
            ? "The simulator is a stand-in inside Hubble. Nothing goes on the network."
            : `Connects to the ${routerWords(connection.type)} at its address below.`}
        </p>
        {group("address")}
        {model.hasPassword && !simulated ? (
          <div
            data-hubble-field-row
            data-layout="row"
            className="router-settings-password"
          >
            <span data-hubble-field-label>Password</span>
            <span data-hubble-field-hint>
              Set in Module Connections, which keeps it secret
            </span>
            {bridge.hostFeatures?.includes(CONNECTION_SETTINGS_FEATURE) &&
            typeof bridge.openConnections === "function" ? (
              <button
                type="button"
                data-hubble-button="quiet"
                data-hubble-key="connection-open-connections"
                onClick={() => {
                  void bridge.openConnections!().catch(() => {});
                }}
              >
                Open Module Connections
              </button>
            ) : null}
          </div>
        ) : null}
        {group("size")}
        {group("timing")}
      </section>
      <footer
        ref={pinnedStrip}
        className="router-action-bar router-settings-strip"
        data-hubble-strip="actions"
        aria-label="Connection changes"
      >
        <div data-hubble-group>
          <button
            type="button"
            data-hubble-button="quiet"
            data-hubble-key="connection-discard"
            data-hubble-tip={
              pending ? undefined : "No connection settings changed"
            }
            disabled={!pending || saving}
            onClick={discard}
          >
            Discard changes
          </button>
        </div>
        <span data-hubble-spacer />
        {/* The read-back and the button it reads back for wrap together, at the right. */}
        <div data-hubble-group>
          <span
            data-hubble-strip-text
            role="status"
            data-tone={errorIds.length > 0 ? "attention" : undefined}
          >
            {stripText}
          </span>
          <button
            type="button"
            data-hubble-button="main"
            data-hubble-key="connection-save"
            data-busy-verb="Saving"
            aria-busy={saving ? "true" : undefined}
            aria-label={`Save and reconnect ${name}`}
            data-hubble-tip={
              !editable
                ? "Set in Module Connections"
                : pending
                  ? undefined
                  : "Change a connection setting first"
            }
            // Busy, not disabled, while saving: the button keeps focus, and a second press waits.
            disabled={!editable || (!pending && !saving)}
            onClick={() => void save()}
          >
            Save and reconnect
          </button>
        </div>
      </footer>
    </>
  );
}

function routerWords(type: ConnectionView["type"]): string {
  return {
    "ross-ultrix-ogp": "Ultrix",
    "evertz-quartz": "Quartz",
    "blackmagic-videohub": "Videohub",
    "aja-kumo": "KUMO",
  }[type];
}

/** The line under a box: what it is, or what the router reports for it. */
function fieldHint(
  item: ConnectionField,
  connection: ConnectionView,
  portHint: string,
): string | null {
  switch (item.id) {
    case "host":
      return "The router's control address";
    case "port":
      return portHint;
    case "sourceLimit":
    case "destinationLimit": {
      const reported =
        item.id === "sourceLimit"
          ? connection.detectedSourceCount
          : connection.detectedDestinationCount;
      if (reported !== null && !connection.simulated)
        return `The router reports ${String(reported)}`;
      return item.field.description ?? null;
    }
    case "levels":
      return connection.type === "evertz-quartz" ? "Up to 26" : "Up to 256";
    case "requestTimeoutMs":
      return "How long to wait for an answer, in milliseconds";
    case "reconnectDelayMs":
      return "How long to wait before trying again, in milliseconds";
    case "refreshIntervalSeconds":
      return item.field.description ?? "In seconds";
    default:
      return item.field.description ?? null;
  }
}

/**
 * Whether the connection the page last heard of runs with these saved values: the run that
 * took the save, not the one before it. A value the page is not told of counts as taken.
 */
function runsWith(
  connection: ConnectionView,
  values: Readonly<Record<string, SettingValue>>,
): boolean {
  const running = runningSettings(connection);
  return Object.entries(values).every(
    ([id, value]) => running[id] === undefined || running[id] === value,
  );
}

/** Whether the Connection side can read and save on this Hubble. */
export function canSetConnection(bridge: SettingsViewBridge): boolean {
  return (
    bridge.hostFeatures?.includes(CONNECTION_SETTINGS_FEATURE) === true &&
    typeof bridge.readSettings === "function" &&
    typeof bridge.saveSettings === "function"
  );
}
