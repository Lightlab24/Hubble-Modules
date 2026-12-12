import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

/**
 * The page kit pieces the Matrix view waits for, and what it draws in their place until each
 * lands (router-kit-pieces is building them in Hubble's page kit). Everything the Matrix view
 * draws that is not yet a kit piece is here and nowhere else, so the switch is this file:
 *
 * 1. A 28px crosspoint column with a standing heading. Until then: the column is our own
 *    `<col>` width, and the heading's name stands on end in an element of our own
 *    (`CrosspointHeading`), inside Hubble's column heading.
 * 2. A 30px sheet row. Until then: Hubble's 38px row; the sheet reads the drawn height, so
 *    nothing here changes when the row does.
 * 3. A side panel that docks and pushes the page. Until then: `DockedPanel`, a region of our own
 *    beside the sheet. Hubble's `mountSidePanel` lies over the sheet's right edge and never
 *    pushes it, which would hide the last sources under the levels.
 *
 * A crosspoint's mark pictures the router's own routes, so it stays the module's own element
 * (its `data-hubble-own` reason is written out on each element, for `validate`) after the kit
 * pieces land.
 */
export const MATRIX_CROSSPOINT_WIDTH = 28;

/** A source's heading: its name on end over its number, or the number alone when compact. */
export function CrosspointHeading({
  name,
  number,
  compact,
}: {
  readonly name: string;
  readonly number: number;
  readonly compact: boolean;
}): React.JSX.Element {
  return (
    <span className="router-matrix-heading" data-hubble-own="A crosspoint column's standing heading, until the page kit draws one">
      {compact ? null : (
        <span className="router-matrix-heading-name">{name}</span>
      )}
      <span className="router-matrix-heading-number">{number}</span>
    </span>
  );
}

/**
 * A panel docked at the right of `MatrixView`'s body, which gives the sheet the room that is
 * left. Folded, it is not drawn at all. Its heading folds it.
 */
export function DockedPanel({
  id,
  title,
  foldLabel,
  onFold,
  children,
  footer,
}: {
  readonly id: string;
  readonly title: string;
  readonly foldLabel: string;
  readonly onFold: () => void;
  readonly children: ReactNode;
  readonly footer?: ReactNode;
}): React.JSX.Element {
  return (
    <section
      id={id}
      className="router-matrix-dock"
      aria-labelledby={`${id}-title`}
      data-hubble-own="Levels to change docks beside the sheet and pushes it, until the page kit's side panel docks"
    >
      <div
        className="router-matrix-dock-heading"
        data-hubble-strip="toolbar"
        role="toolbar"
        aria-label={title}
      >
        <span data-hubble-strip-title id={`${id}-title`}>
          {title}
        </span>
        <span data-hubble-spacer />
        <button
          type="button"
          data-hubble-button="quiet"
          data-hubble-key={`${id}-fold`}
          aria-label={foldLabel}
          data-hubble-tip={foldLabel}
          onClick={onFold}
        >
          <ChevronRight aria-hidden="true" size={14} />
        </button>
      </div>
      <div className="router-matrix-dock-body">{children}</div>
      {footer === undefined ? null : (
        <div className="router-matrix-dock-footer">{footer}</div>
      )}
    </section>
  );
}

/** The chevron the toolbar's Levels button shows: toward where the panel goes. */
export function FoldChevron({
  open,
}: {
  readonly open: boolean;
}): React.JSX.Element {
  return open ? (
    <ChevronRight aria-hidden="true" size={14} />
  ) : (
    <ChevronLeft aria-hidden="true" size={14} />
  );
}
