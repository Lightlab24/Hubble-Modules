import { useLayoutEffect, useRef } from "react";

import {
  toggleLevel,
  type MatrixLevel,
  type MatrixMark,
  type MatrixRoutesShown,
  type MatrixSubject,
} from "./matrix-model.js";

/**
 * What "Levels to change" holds, in the panel the kit docks at the right of the Matrix view
 * (matrix-kit.tsx): All levels and a tick per level by name. A press on a crosspoint changes only
 * the ticked levels. The panel's heading folds it away; the toolbar's Levels button opens it
 * again. A one-level router has no panel: this draws nothing. Under the levels, View routes: which
 * levels' routes the marks show, the ticked ones unless the operator picks every level or one, as
 * the Patch lists' View routes did. Last, what each mark means.
 */
export interface LevelsPanelProps {
  readonly levels: readonly MatrixLevel[];
  readonly ticked: readonly number[];
  /** View routes: "ticked" follows the ticked levels. */
  readonly shown: MatrixRoutesShown;
  readonly onShownChange: (shown: MatrixRoutesShown) => void;
  readonly subject: MatrixSubject;
  /** False while route truth can't be trusted: the ticks show, and do not change. */
  readonly enabled: boolean;
  readonly onTickedChange: (levels: readonly number[]) => void;
}

export function LevelsPanel({
  levels,
  ticked,
  shown,
  onShownChange,
  subject,
  enabled,
  onTickedChange,
}: LevelsPanelProps): React.JSX.Element | null {
  if (levels.length < 2) return null;
  const chosen = new Set(ticked);
  const count = levels.filter(({ level }) => chosen.has(level)).length;
  const all = count === levels.length;
  return (
    <>
      <div className="router-matrix-levels-all">
        <CheckRow
          label="All levels"
          strong
          checked={all}
          mixed={count > 0 && !all}
          disabled={!enabled}
          keyName="levels-all"
          note={all ? String(levels.length) : `${String(count)} of ${String(levels.length)}`}
          onChange={(on) => {
            onTickedChange(on ? levels.map(({ level }) => level) : []);
          }}
        />
      </div>
      <ul className="router-matrix-levels" aria-label="Levels">
        {levels.map(({ level, name }) => (
          <li key={level}>
            <CheckRow
              label={name}
              checked={chosen.has(level)}
              mixed={false}
              disabled={!enabled}
              keyName={`level-${String(level)}`}
              onChange={(on) => {
                onTickedChange(toggleLevel(ticked, level, on, levels));
              }}
            />
          </li>
        ))}
      </ul>
      <label className="router-matrix-view-routes">
        <span data-hubble-label>View routes</span>
        <select
          data-hubble-field
          data-hubble-key="view-level"
          aria-label="View routes on"
          value={typeof shown === "number" ? String(shown) : shown}
          onChange={(event) => {
            const value = event.currentTarget.value;
            onShownChange(
              value === "ticked" || value === "all" ? value : Number(value),
            );
          }}
        >
          <option value="ticked">Levels to change</option>
          <option value="all">All levels</option>
          {levels.map(({ level, name }) => (
            <option key={level} value={String(level)}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <MatrixLegend subject={subject} follows={shown === "ticked"} />
    </>
  );
}

function CheckRow({
  label,
  checked,
  mixed,
  disabled,
  keyName,
  note,
  strong = false,
  onChange,
}: {
  readonly label: string;
  readonly checked: boolean;
  readonly mixed: boolean;
  readonly disabled: boolean;
  readonly keyName: string;
  readonly note?: string;
  readonly strong?: boolean;
  readonly onChange: (checked: boolean) => void;
}): React.JSX.Element {
  const input = useRef<HTMLInputElement | null>(null);
  // Mixed has no attribute: Hubble draws the dash from the property.
  useLayoutEffect(() => {
    if (input.current !== null) input.current.indeterminate = mixed;
  }, [mixed]);
  return (
    <label className="router-matrix-check">
      <input
        ref={input}
        type="checkbox"
        data-hubble-check
        data-hubble-key={keyName}
        checked={checked}
        disabled={disabled}
        onChange={(event) => {
          onChange(event.currentTarget.checked);
        }}
      />
      <span className="router-matrix-check-label">
        {strong ? <strong>{label}</strong> : label}
      </span>
      {note === undefined ? null : (
        <span className="router-matrix-check-note" data-hubble-label>
          {note}
        </span>
      )}
    </label>
  );
}

const LEGENDS: Record<
  MatrixSubject,
  readonly { readonly mark: MatrixMark; readonly words: string }[]
> = {
  routes: [
    { mark: "full", words: "On air: every ticked level" },
    { mark: "half", words: "On air: some ticked levels" },
    { mark: "staged", words: "Staged" },
    { mark: "ring", words: "Leaving" },
  ],
  salvo: [
    { mark: "full", words: "In salvo: every ticked level" },
    { mark: "half", words: "In salvo: some ticked levels" },
    { mark: "ring", words: "On air now, replaced on Recall" },
  ],
};

/** What each mark on the sheet means, in the words of what the sheet shows. */
export function MatrixLegend({
  subject,
  follows = true,
}: {
  readonly subject: MatrixSubject;
  /** False while View routes shows other levels than the ticked ones. */
  readonly follows?: boolean;
}): React.JSX.Element {
  return (
    <ul className="router-matrix-legend" aria-label="Marks">
      {LEGENDS[subject].map(({ mark, words }) => (
        <li key={mark} data-hubble-label>
          <MatrixMarkPicture mark={mark} />
          {follows ? words : words.replace(/ticked (levels?)/u, "$1 shown")}
        </li>
      ))}
    </ul>
  );
}

/** One crosspoint's mark, the module's own picture of a route. */
export function MatrixMarkPicture({
  mark,
}: {
  readonly mark: MatrixMark;
}): React.JSX.Element {
  return (
    <span
      className="router-matrix-mark"
      data-mark={mark}
      data-hubble-own="A crosspoint's mark pictures the router's routes"
      aria-hidden="true"
    />
  );
}
