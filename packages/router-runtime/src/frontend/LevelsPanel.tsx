import { useLayoutEffect, useRef } from "react";

import {
  paintLevels,
  soloLevel,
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
 *
 * Two gestures on the levels beside a press on one: a press dragged over other levels ticks or
 * unticks each as the first one changed, and a Shift-press leaves that level alone ticked, or on
 * the only level ticked, ticks every level but it.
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
  // A press that may become a drag: the level it went down on, what the press does to it, and
  // the ticks as they were then.
  const drag = useRef<{
    readonly from: number;
    readonly on: boolean;
    readonly base: readonly number[];
    over: number;
  } | null>(null);
  // The drag ticked levels itself: the click that ends it on a level must not toggle that level.
  const dragged = useRef(false);
  const levelAt = (target: EventTarget | null): number | null => {
    const row =
      target instanceof Element
        ? target.closest<HTMLElement>("li[data-level]")
        : null;
    return row === null ? null : Number(row.dataset.level);
  };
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
      <ul
        className="router-matrix-levels"
        aria-label="Levels"
        onPointerDown={(event) => {
          dragged.current = false;
          drag.current = null;
          const level = levelAt(event.target);
          if (!enabled || level === null || event.button !== 0 || event.shiftKey)
            return;
          drag.current = {
            from: level,
            on: !chosen.has(level),
            base: ticked,
            over: level,
          };
        }}
        onPointerMove={(event) => {
          const held = drag.current;
          if (held === null) return;
          if ((event.buttons & 1) === 0) {
            drag.current = null;
            return;
          }
          const level = levelAt(event.target);
          if (level === null || level === held.over) return;
          held.over = level;
          dragged.current = true;
          onTickedChange(
            paintLevels(held.base, held.from, level, held.on, levels),
          );
        }}
        onClickCapture={(event) => {
          drag.current = null;
          if (dragged.current) {
            dragged.current = false;
            event.preventDefault();
            return;
          }
          const level = levelAt(event.target);
          if (!enabled || level === null || !event.shiftKey) return;
          event.preventDefault();
          onTickedChange(soloLevel(ticked, level, levels));
        }}
      >
        {levels.map(({ level, name }) => (
          <li key={level} data-level={level}>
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
