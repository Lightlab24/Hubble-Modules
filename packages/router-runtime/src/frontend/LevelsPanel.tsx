import { useLayoutEffect, useRef } from "react";

import { DockedPanel } from "./matrix-kit.js";
import {
  toggleLevel,
  type MatrixLevel,
  type MatrixMark,
  type MatrixSubject,
} from "./matrix-model.js";

/**
 * "Levels to change", docked at the right of the Matrix view: All levels and a tick per level by
 * name. A press on a crosspoint changes only the ticked levels. Its heading folds it away; the
 * toolbar's Levels button opens it again. A one-level router has no panel: this draws nothing.
 * Under the levels, what each mark means.
 */
export interface LevelsPanelProps {
  /** The element id, for the Levels button's `aria-controls`. */
  readonly id: string;
  readonly levels: readonly MatrixLevel[];
  readonly ticked: readonly number[];
  readonly subject: MatrixSubject;
  /** A short view: the key to the marks scrolls with the levels, so the levels keep their room. */
  readonly compact?: boolean;
  /** False while route truth can't be trusted: the ticks show, and do not change. */
  readonly enabled: boolean;
  readonly onTickedChange: (levels: readonly number[]) => void;
  readonly onFold: () => void;
}

export function LevelsPanel({
  id,
  levels,
  ticked,
  subject,
  compact = false,
  enabled,
  onTickedChange,
  onFold,
}: LevelsPanelProps): React.JSX.Element | null {
  if (levels.length < 2) return null;
  const chosen = new Set(ticked);
  const count = levels.filter(({ level }) => chosen.has(level)).length;
  const all = count === levels.length;
  return (
    <DockedPanel
      id={id}
      title="Levels to change"
      foldLabel="Fold Levels to change"
      onFold={onFold}
      {...(compact ? {} : { footer: <MatrixLegend subject={subject} /> })}
    >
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
      {compact ? <MatrixLegend subject={subject} /> : null}
    </DockedPanel>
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
}: {
  readonly subject: MatrixSubject;
}): React.JSX.Element {
  return (
    <ul className="router-matrix-legend" aria-label="Marks">
      {LEGENDS[subject].map(({ mark, words }) => (
        <li key={mark} data-hubble-label>
          <MatrixMarkPicture mark={mark} />
          {words}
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
