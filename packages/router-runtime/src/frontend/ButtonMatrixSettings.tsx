import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { createModuleFrontendClient } from "@hubble/module-sdk/frontend";
import type { PageBridge } from "./page-client.js";
import {
  ButtonMatrixSettingsModel,
  MAX_ROUTING_GROUPS,
  followRoutingRevision,
  groupNameProblem,
  type ButtonMatrixSettingsRow,
} from "./button-matrix-settings.js";
import { SettingSwitch } from "./SettingSwitch.js";
import { failureReason, sentence, showUndo } from "./failure-toast.js";
import { RouterTourActiveContext } from "./RouterView.js";
import { TOUR_SAMPLE_NOTICE, createTourSampleGroups } from "./tour-mock-data.js";
import { uuid } from "./uuid.js";

type ModuleFrontendClient = ReturnType<typeof createModuleFrontendClient>;
export type ButtonMatrixSettingsBridge = PageBridge &
  Pick<ModuleFrontendClient, "subscribe">;

/**
 * The Button Matrix's Automatic Take and routing groups. Connection settings
 * and the Router page both show this, and both save to the same document.
 */
export function ButtonMatrixSettings({
  bridge,
  failed,
  revision,
}: {
  readonly bridge: ButtonMatrixSettingsBridge;
  readonly failed: (message: string) => void;
  /** Changes when the Router page learns that routing contexts changed. */
  readonly revision?: string;
}) {
  const tourActive = useContext(RouterTourActiveContext);
  const [rows, setRows] = useState<readonly ButtonMatrixSettingsRow[] | null>(
    null,
  );
  const model = useRef<ButtonMatrixSettingsModel | null>(null);
  const reload = useRef<() => void>(() => {});
  const failedRef = useRef(failed);
  failedRef.current = failed;
  useEffect(() => {
    let live = true;
    const created = new ButtonMatrixSettingsModel(
      bridge,
      (next) => {
        if (live) setRows(next);
      },
      (failure) => {
        if (live) failedRef.current(failure);
      },
      uuid,
    );
    model.current = created;
    reload.current = () =>
      void created.load().catch((error) => {
        if (live)
          failedRef.current(
            `Routing settings weren't loaded: ${failureReason(error)}`,
          );
      });
    reload.current();
    // The other screen, or another window, can change the same saved values.
    const stop = bridge.subscribe(
      followRoutingRevision(() => reload.current()),
    );
    return () => {
      live = false;
      stop();
    };
  }, [bridge]);
  const seenRevision = useRef(revision);
  useEffect(() => {
    if (revision === seenRevision.current) return;
    seenRevision.current = revision;
    reload.current();
  }, [revision]);

  if (rows === null || rows.length === 0) {
    if (tourActive) {
      const sampleRow: ButtonMatrixSettingsRow = {
        contextId: "tour-sample-context",
        name: "Router",
        automaticTake: true,
        groups: [],
      };
      return (
        <div className="button-matrix-settings">
          <KeyTextSetting bridge={bridge} failed={failed} revision={revision} />
          <ContextSettings
            row={sampleRow}
            named={false}
            model={model}
            tourActive
            sampleContext
          />
        </div>
      );
    }
    if (rows === null)
      return (
        <p className="button-matrix-note">Loading Button Matrix settings…</p>
      );
    return (
      <p className="button-matrix-note">
        Add a routing module connection to set its Button Matrix Automatic Take
        and groups.
      </p>
    );
  }
  return (
    <div className="button-matrix-settings">
      <KeyTextSetting bridge={bridge} failed={failed} revision={revision} />
      {rows.map((row) => (
        <ContextSettings
          key={row.contextId}
          row={row}
          named={rows.length > 1}
          model={model}
          tourActive={tourActive}
        />
      ))}
    </div>
  );
}

/**
 * What a key shows when its Button Text is `=` its SRC / DST cell: the router's name, or the
 * number with it. One switch for the whole router; it shows at once and saves behind.
 */
function KeyTextSetting({
  bridge,
  failed,
  revision,
}: {
  readonly bridge: ButtonMatrixSettingsBridge;
  readonly failed: (message: string) => void;
  readonly revision: string | undefined;
}) {
  const [numbers, setNumbers] = useState(false);
  const [loaded, setLoaded] = useState(false);
  /** Saves go in order; a read must not undo a choice still on its way. */
  const saves = useRef<Promise<unknown>>(Promise.resolve());
  const pending = useRef(0);
  useEffect(() => {
    let live = true;
    void bridge
      .call("key-text")
      .then((value) => {
        if (!live || pending.current > 0) return;
        setNumbers((value as { numbers?: unknown } | null)?.numbers === true);
        setLoaded(true);
      })
      .catch(() => {
        // An older module build has no such setting: leave the switch off and unavailable.
      });
    return () => {
      live = false;
    };
  }, [bridge, revision]);
  return (
    <section
      className="button-matrix-context"
      aria-label="Key text"
      data-tour-target="key-text"
    >
      {/* Hubble's switch brings its own name, so the setting is the switch and its hint. */}
      <div className="button-matrix-setting">
        <SettingSwitch
          label="Number with the name on keys"
          checked={numbers}
          disabled={!loaded}
          disabledReason="Loading this setting"
          onChange={(next) => {
            const before = numbers;
            setNumbers(next);
            pending.current += 1;
            saves.current = saves.current
              .then(() => bridge.call("set-key-text", { numbers: next }))
              .catch((error) => {
                // Put it back only if nothing newer was chosen since.
                if (pending.current === 1) setNumbers(before);
                failed(
                  `Key text setting wasn't saved: ${failureReason(error)}`,
                );
              })
              .finally(() => {
                pending.current -= 1;
              });
          }}
        />
        <span data-hubble-field-hint>
          A key whose Button Text is = its SRC / DST cell shows the router's
          name, and a switch shows the destination it is on. Turn on to put the
          number first, like 6 DIT 1. Saves immediately.
        </span>
      </div>
    </section>
  );
}

function ContextSettings({
  row,
  named,
  model,
  tourActive = false,
  sampleContext = false,
}: {
  readonly row: ButtonMatrixSettingsRow;
  readonly named: boolean;
  readonly model: React.RefObject<ButtonMatrixSettingsModel | null>;
  readonly tourActive?: boolean;
  readonly sampleContext?: boolean;
}) {
  const showingSampleGroups = tourActive && row.groups.length === 0;
  const displayedGroups = showingSampleGroups
    ? createTourSampleGroups()
    : row.groups;
  const prefix = named ? `${row.name}: ` : "";
  // Deleting a group removes the button that was pressed. Focus goes to the group that took
  // its place, or the last one, or Add group: never nowhere.
  const section = useRef<HTMLElement | null>(null);
  const focusAfterDelete = useRef<number | null>(null);
  useLayoutEffect(() => {
    const index = focusAfterDelete.current;
    if (index === null) return;
    focusAfterDelete.current = null;
    const buttons = section.current?.querySelectorAll<HTMLButtonElement>(
      ".router-group-row button",
    );
    (
      buttons?.[Math.min(index, (buttons.length || 1) - 1)] ??
      section.current?.querySelector<HTMLButtonElement>(
        ".button-matrix-add-group",
      )
    )?.focus();
  }, [row.groups]);
  return (
    <section
      ref={section}
      className="button-matrix-context"
      aria-label={named ? row.name : undefined}
    >
      {named && <h3>{row.name}</h3>}
      {/* The keys' own Automatic Take, saved with the groups: not the Router page's. Each group
          has its own, in its row; with no groups the keys have this one. */}
      {row.groups.length === 0 && !showingSampleGroups && (
        <div className="button-matrix-setting">
          <SettingSwitch
            label={`${prefix}Automatic Take on keys`}
            checked={row.automaticTake}
            onChange={(enabled) => {
              model.current?.setAutomaticTake(row.contextId, enabled);
            }}
          />
          <span data-hubble-field-hint>
            Select SRC keys route at once. Turn off to hold the selection until
            a Take key. Saves immediately.
          </span>
        </div>
      )}
      <div className="button-matrix-groups" data-tour-target="groups-list">
        <div className="button-matrix-groups-heading">
          <div>
            <strong>Button Matrix groups</strong>
            <span>
              Each group keeps its own source and destination selection, and its
              own Automatic Take: on, its Select SRC keys route at once; off,
              they wait for its Take key. Saves immediately.
            </span>
          </div>
          {showingSampleGroups ? (
            <span
              data-hubble-tag=""
              data-tone="simulated"
              data-hubble-tip={TOUR_SAMPLE_NOTICE}
            >
              Sample data
            </span>
          ) : (
            <span data-hubble-tag>
              {String(row.groups.length)} of {String(MAX_ROUTING_GROUPS)}
            </span>
          )}
        </div>
        {displayedGroups.length === 0 && (
          <p className="button-matrix-note">No Button Matrix groups yet</p>
        )}
        {displayedGroups.length > 0 && (
          <ol aria-label={`${prefix}Routing groups`}>
            {displayedGroups.map((group, position) => (
              <GroupName
                key={group.id}
                id={`${row.contextId}:${group.id}`}
                // Each field has its own name: "Routing group name" twice reads as one field.
                label={`${prefix}Name of group ${String(position + 1)}`}
                name={group.name}
                automaticTake={group.automaticTake}
                readOnlySample={showingSampleGroups}
                problem={(typed) =>
                  groupNameProblem(
                    typed,
                    displayedGroups.filter(({ id }) => id !== group.id),
                  )
                }
                setAutomaticTake={(enabled) => {
                  if (showingSampleGroups) return;
                  model.current?.setGroupAutomaticTake(
                    row.contextId,
                    group.id,
                    enabled,
                  );
                }}
                rename={(name) =>
                  showingSampleGroups
                    ? Promise.resolve()
                    : (model.current?.renameGroup(row.contextId, group.id, name) ??
                      Promise.reject(new Error("Routing settings unavailable")))
                }
                remove={() => {
                  if (showingSampleGroups) return;
                  // Gone at once, with Undo: the group comes back with the same identity, in
                  // the same place, so keys that select into it work again.
                  const index = row.groups.findIndex(
                    ({ id }) => id === group.id,
                  );
                  focusAfterDelete.current = index;
                  model.current?.deleteGroup(row.contextId, group.id);
                  showUndo(`Deleted group ${group.name}`, () => {
                    model.current?.restoreGroup(row.contextId, group, index);
                  });
                }}
              />
            ))}
          </ol>
        )}
        <button
          type="button"
          className="button-matrix-add-group"
          data-hubble-button="other"
          data-hubble-key={`add-group:${row.contextId}`}
          data-hubble-tip={
            sampleContext
              ? TOUR_SAMPLE_NOTICE
              : row.groups.length >= MAX_ROUTING_GROUPS
                ? `${String(MAX_ROUTING_GROUPS)} groups is the most there can be`
                : undefined
          }
          disabled={sampleContext || row.groups.length >= MAX_ROUTING_GROUPS}
          onClick={() => {
            if (!sampleContext) model.current?.addGroup(row.contextId);
          }}
        >
          Add group
        </button>
      </div>
    </section>
  );
}

function GroupName({
  id,
  label,
  name,
  automaticTake,
  readOnlySample = false,
  problem,
  setAutomaticTake,
  rename,
  remove,
}: {
  /** Stable across redraws, so Hubble keeps the caret in this field. */
  readonly id: string;
  /** The field's own name, by the group's place in the list. */
  readonly label: string;
  readonly name: string;
  /** The group's own Automatic Take, shown at once and saved behind. */
  readonly automaticTake: boolean;
  /** True when rendering a read-only Setup tour sample group. */
  readonly readOnlySample?: boolean;
  /** What is wrong with a typed name, or null. */
  readonly problem: (name: string) => string | null;
  readonly setAutomaticTake: (enabled: boolean) => void;
  readonly rename: (name: string) => Promise<void>;
  readonly remove: () => void;
}) {
  const [draft, setDraft] = useState(name),
    active = useRef(false),
    dirty = useRef(false),
    editVersion = useRef(0);
  // A name the page or the workspace would not take: the box keeps what was typed (a cleared name
  // stays blank), red, with the reason under it. No toast: nothing broke, and the group keeps the
  // name it had.
  const [refusal, setRefusal] = useState<string | null>(null);
  useEffect(() => {
    if (!active.current && !dirty.current) setDraft(name);
  }, [name]);
  const errorId = `group-name-error:${id}`;
  return (
    <li>
      {/* Named by the group, so its switch reads "Stage Left, Automatic Take" and not one of
          several "Automatic Take" switches. */}
      <div className="router-group-row" role="group" aria-label={name}>
        <span className="router-group-name">
          <input
            data-hubble-field
            data-hubble-key={`group-name:${id}`}
            aria-label={label}
            aria-invalid={refusal === null ? undefined : "true"}
            aria-describedby={refusal === null ? undefined : errorId}
            readOnly={readOnlySample}
            data-hubble-tip={readOnlySample ? TOUR_SAMPLE_NOTICE : undefined}
            value={draft}
            onFocus={() => {
              active.current = true;
            }}
            onChange={(event) => {
              dirty.current = true;
              editVersion.current++;
              setRefusal(null);
              setDraft(event.target.value);
            }}
            onBlur={() => {
              active.current = false;
              if (!dirty.current) return;
              // Typed back to the name it has: nothing to save, and nothing wrong.
              if (draft.trim() === name) {
                dirty.current = false;
                setRefusal(null);
                setDraft(name);
                return;
              }
              const found = problem(draft);
              if (found !== null) {
                setRefusal(found);
                return;
              }
              const version = editVersion.current;
              void rename(draft)
                .then(() => {
                  if (version === editVersion.current) {
                    dirty.current = false;
                    setDraft(draft.trim());
                  }
                })
                // A name that wasn't saved stays in the field so the operator can correct it.
                .catch((error: unknown) => {
                  if (version === editVersion.current)
                    setRefusal(`Not saved: ${sentence(failureReason(error))}`);
                });
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
            }}
          />
          {/* The line under the box is kept for the reason, so a refusal moves nothing. */}
          <span data-hubble-field-error id={errorId} aria-live="polite">
            {refusal ?? ""}
          </span>
        </span>
        <SettingSwitch
          label="Automatic Take"
          checked={automaticTake}
          disabled={readOnlySample}
          disabledReason={TOUR_SAMPLE_NOTICE}
          onChange={setAutomaticTake}
        />
        <button
          type="button"
          data-hubble-button="danger"
          data-hubble-key={`group-delete:${id}`}
          aria-label={`Delete group ${name}`}
          disabled={readOnlySample}
          data-hubble-tip={readOnlySample ? TOUR_SAMPLE_NOTICE : undefined}
          onClick={remove}
        >
          Delete group
        </button>
      </div>
    </li>
  );
}
