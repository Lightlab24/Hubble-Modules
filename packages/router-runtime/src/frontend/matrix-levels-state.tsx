import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import {
  DEFAULT_MATRIX_LAYOUT,
  tickedLevelsOf,
  withLevelsOpen,
  withTickedLevels,
  type MatrixLayout,
  type MatrixLayoutPart,
} from "../matrix-layout.js";
import { PreferenceSaveQueue } from "./preference-save-queue.js";

/**
 * The Matrix's "Levels to change" as last left (matrix-layout.ts), for Routes and for Salvos.
 *
 * The page that saves it (main.tsx) provides `MatrixLayoutContext`: `layout` is what it shows now,
 * and `update` shows a change at once and saves it in order, putting back what was saved if the
 * save is refused while no newer change waits. Without a provider (a preview of one view, a test)
 * the layout lives on the page until it closes.
 */
export interface MatrixLayoutStore {
  readonly layout: MatrixLayout;
  /** Applies a change to the newest layout, shown at once and then saved. */
  readonly update: (change: (current: MatrixLayout) => MatrixLayout) => void;
}

export const MatrixLayoutContext = createContext<MatrixLayoutStore | null>(
  null,
);

/**
 * Keeps the layout for the page under it: each change shows at once, saves run in order through
 * `save`, and a refused save puts back what was last saved, unless a newer change already waits,
 * and says so through `failed` (Hubble's fading failure toast).
 */
export function MatrixLayoutSaver({
  initial,
  save,
  failed,
  children,
}: {
  readonly initial: MatrixLayout;
  readonly save: (layout: MatrixLayout) => Promise<unknown>;
  readonly failed: (message: string) => void;
  readonly children: ReactNode;
}): React.JSX.Element {
  const [layout, setLayout] = useState(initial);
  const [queue] = useState(
    () =>
      new PreferenceSaveQueue<MatrixLayout>(
        initial,
        save,
        setLayout,
        (reason) => {
          failed(`The Matrix levels weren't saved: ${reason}`);
        },
      ),
  );
  const store = useMemo<MatrixLayoutStore>(
    () => ({
      layout,
      update: (change) => {
        const next = change(queue.value);
        if (next !== queue.value) void queue.set(next);
      },
    }),
    [layout, queue],
  );
  return (
    <MatrixLayoutContext.Provider value={store}>
      {children}
    </MatrixLayoutContext.Provider>
  );
}

/** Where the kit lays the Levels panel over the crosspoints instead of beside them. */
export const MATRIX_LEVELS_OVER_QUERY = "(max-width: 760px)";

export interface MatrixLevelsState {
  /** The ticked levels, in the router's order. */
  readonly ticked: readonly number[];
  readonly setTicked: (levels: readonly number[]) => void;
  /** The Levels panel is open. */
  readonly open: boolean;
  readonly setOpen: (open: boolean) => void;
}

/**
 * One part's Levels panel: the ticked levels on a router with `configuredLevels`, and its fold.
 * Until the operator first folds or opens it, the panel is open, or folded in a window where the
 * kit would lay it over the crosspoints (read once, as the view opens).
 */
export function useMatrixLevels(
  part: MatrixLayoutPart,
  configuredLevels: readonly number[],
): MatrixLevelsState {
  const store = useContext(MatrixLayoutContext);
  const [own, setOwn] = useState(DEFAULT_MATRIX_LAYOUT);
  const [openAtFirst] = useState(
    () =>
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function" ||
      !window.matchMedia(MATRIX_LEVELS_OVER_QUERY).matches,
  );
  const layout = store?.layout ?? own;
  const update = store?.update;
  const change = useCallback(
    (next: (current: MatrixLayout) => MatrixLayout): void => {
      if (update === undefined) setOwn(next);
      else update(next);
    },
    [update],
  );
  const setTicked = useCallback(
    (levels: readonly number[]): void => {
      change((current) =>
        withTickedLevels(current, part, levels, configuredLevels),
      );
    },
    [change, configuredLevels, part],
  );
  const setOpen = useCallback(
    (open: boolean): void => {
      change((current) => withLevelsOpen(current, part, open));
    },
    [change, part],
  );
  const saved = layout[part];
  // The same array until the ticks or the router's levels change, so the marks redraw only then.
  const ticked = useMemo(
    () => tickedLevelsOf(saved, configuredLevels),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [saved.tickedLevels, configuredLevels],
  );
  return {
    ticked,
    setTicked,
    open: saved.levelsOpen ?? openAtFirst,
    setOpen,
  };
}
