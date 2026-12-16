/**
 * The page kit's overlays, as a module page asks for them: a dialog, a form in a dialog, a side
 * panel, a popover and an action menu. Hubble draws each one, moves focus in and back, and names
 * the opener for assistive technology. The page supplies words, its own body element and what a
 * press does.
 *
 * This file imports nothing, so the public SDK copies it as it is. Optional values also take
 * `undefined`, so a page can write `disabledReason: ready ? undefined : 'Choose a project'`.
 */

/** What every mounted piece of the kit answers to. */
export interface MountedOverlay {
  /** Reads the options again and redraws what changed. Focus stays where it is. */
  update(): void
  /** Closes the piece without calling `onClose`, and takes every listener away. */
  dispose(): void
}

/**
 * How wide a dialog is. `normal` is 380px (`--hubble-dialog-width`): a question, a form of a few
 * fields. `wide` is 760px (`--hubble-dialog-width-wide`): a review the operator reads before
 * pressing, such as a table of what will change. Either is never wider than the window less the
 * veil's 24px each side. Hubble has no other size, so two pages' review dialogs are one width.
 */
export type DialogSize = 'normal' | 'wide'

/** How a button in a dialog is drawn. The last action is `main` unless it says otherwise. */
export type DialogActionKind = 'main' | 'other' | 'quiet' | 'danger'

export interface DialogAction {
  /** Stable for as long as the dialog is open. `closed` resolves to it. */
  readonly id: string
  /** A verb and its object: "Add device". */
  readonly label: string
  readonly kind?: DialogActionKind | undefined
  /** Shown beside a spinner while `onPress` is pending: "Adding". Never "Loading". */
  readonly busyVerb?: string | undefined
  /** Why the action cannot be pressed now. The button is disabled and the reason is its hint. */
  readonly disabledReason?: string | undefined
  /**
   * Runs on a press. While a returned promise is pending the button is busy and keeps its look.
   * Returning or resolving `false` keeps the dialog open; anything else closes it. A rejection
   * keeps it open and goes to `onError`.
   */
  readonly onPress?: () => unknown
}

export interface DialogOptions {
  /** The dialog's name, shown as its heading. Say what will happen: "Add device". */
  readonly title: string
  /** The page's own element. Hubble places it under the title and gives it back on close. */
  readonly body: HTMLElement
  /**
   * The commands, primary last. Hubble draws Cancel itself, first. A function is read again on
   * `update()`. Enter in a text box presses the last action.
   */
  readonly actions: readonly DialogAction[] | (() => readonly DialogAction[])
  /** A destructive dialog: focus starts on Cancel and the last action is drawn as `danger`. */
  readonly danger?: boolean | undefined
  /** Cancel's words. Default "Cancel". */
  readonly cancelLabel?: string | undefined
  /** How wide the dialog is. See `DialogSize`. Default `normal`. */
  readonly size?: DialogSize | undefined
  /** After the dialog has gone: the pressed action's id, or `null` for Cancel and Escape. */
  readonly onClose?: (result: string | null) => void
  readonly onError?: (error: Error) => void
}

export interface MountedDialog extends MountedOverlay {
  /** The dialog Hubble drew. In the page only while it is the open one. */
  readonly element: HTMLElement
  /** The pressed action's id, or `null` for Cancel, Escape, `close()` and `dispose()`. */
  readonly closed: Promise<string | null>
  /** Cancels: the same as Escape. */
  close(): void
}

export type PromptFieldType = 'text' | 'number' | 'password' | 'select'
export type PromptValue = string | number

export interface PromptFieldChoice {
  readonly value: string
  readonly label: string
}

export interface PromptField {
  /** The key of this field's value in the result. */
  readonly id: string
  readonly label: string
  /** Default `text`. */
  readonly type?: PromptFieldType | undefined
  readonly value?: PromptValue | undefined
  readonly placeholder?: string | undefined
  /** One line under the box. */
  readonly hint?: string | undefined
  /** An empty value is refused with "Enter <label>". */
  readonly required?: boolean | undefined
  /** For `number`. */
  readonly min?: number | undefined
  readonly max?: number | undefined
  readonly step?: number | undefined
  /** For `select`. */
  readonly choices?: readonly PromptFieldChoice[]
  /** A reason the value cannot be used, or `null`. Runs on submit; the typed value stays. */
  readonly validate?: (value: PromptValue) => string | null
}

export interface PromptFormOptions {
  readonly title: string
  /** One sentence under the title, when the title alone does not say enough. */
  readonly message?: string | undefined
  readonly fields: readonly PromptField[]
  /** The verb of the title again: "Add device". */
  readonly submitLabel: string
  /** Shown while `onSubmit` is pending: "Adding". */
  readonly busyVerb?: string | undefined
  readonly cancelLabel?: string | undefined
  readonly danger?: boolean | undefined
  /** How wide the dialog is, as `mountDialog`'s `size`. Default `normal`. */
  readonly size?: DialogSize | undefined
  /**
   * Runs with valid values before the dialog closes, and may return a promise. Return (or
   * resolve to) an object of reasons by field id to keep it open with those fields marked; a
   * rejection keeps it open and shows the error's message.
   */
  readonly onSubmit?: (values: Readonly<Record<string, PromptValue>>) => unknown
  readonly onError?: (error: Error) => void
}

/** The values by field id, or `null` when the operator cancelled. */
export type PromptFormResult = Readonly<Record<string, PromptValue>> | null

export interface SidePanelOptions {
  /**
   * The region the panel lies over, at its right edge, and never resizes. Docked: the region
   * the panel docks in, at its right, beside the region's content (its other children).
   */
  readonly root: HTMLElement
  /** The panel's name, shown in its header. A function is read again on `update()`. */
  readonly title: string | (() => string)
  /** The page's own element, in the scrolling middle. */
  readonly body: HTMLElement
  /** The page's own element, in the strip at the bottom: usually the panel's buttons. */
  readonly footer?: HTMLElement
  /** The button that opens and closes the panel. Hubble presses it and names the panel on it. */
  readonly opener?: HTMLElement
  /** A press outside the panel closes it. Default `false`: the operator works beside it. */
  readonly closeOnOutsidePress?: boolean | undefined
  /** After the panel closed by Escape, its close button, its opener or an outside press. */
  readonly onClose?: () => void
  /**
   * Docks the panel at the right of `root`, beside its content, which it pushes: Hubble lays the
   * region out as a row while the panel is mounted, the content taking the room the panel leaves.
   * No shadow and no entrance: it is part of the page. Its heading's button folds it away (to
   * the right, "Fold …") and the region's content takes the room back; `opener` unfolds it. The
   * keyboard stays where it is when it unfolds, and Escape and a press outside are the page's.
   * In a window 760px wide or narrower it lies over the region's right edge as a panel that is
   * not docked does, with its close button, Escape, and the keyboard moved into it; it changes
   * form, open or folded, as the window crosses that width. Default `false`.
   */
  readonly dock?: boolean | undefined
  /**
   * Open at once, without moving the keyboard: the page's saved state for a docked panel that
   * was left open. Default `false`: the panel starts folded (or closed) until it is opened.
   */
  readonly open?: boolean | undefined
  /**
   * After every open and every fold or close, by the operator or by the page's own call, with
   * the state it is in now: the page saves it, for a docked panel's folded state.
   */
  readonly onOpenChange?: (open: boolean) => void
  /**
   * Its width in CSS pixels, never wider than the region. Default Hubble's panel, 320px. A panel
   * of a short list of ticks asks for less.
   */
  readonly width?: number | undefined
  readonly onError?: (error: Error) => void
}

export interface MountedSidePanel extends MountedOverlay {
  readonly element: HTMLElement
  isOpen(): boolean
  open(): void
  close(): void
  toggle(): void
}

export interface PopoverOptions {
  /** The button the popover belongs to. A press opens and closes it. */
  readonly anchor: HTMLElement
  /** The page's own element. */
  readonly body: HTMLElement
  /** The popover's name for assistive technology. */
  readonly label: string
  /** Which edge of the anchor it lines up with. Default `start`. */
  readonly align?: 'start' | 'end' | undefined
  /**
   * The popover's width in CSS pixels, for a body that needs more than the 260px it has by
   * default (`--hubble-popover-width`): a list of saved devices with their serials. Hubble writes
   * it on the popover; the page writes no rule for a kit surface. Never wider than the window
   * less 8px each side.
   */
  readonly width?: number | undefined
  /**
   * The least and the most width, in CSS pixels. With either and no `width`, the popover is as
   * wide as its body asks, between the two.
   */
  readonly minWidth?: number | undefined
  readonly maxWidth?: number | undefined
  readonly onOpen?: () => void
  readonly onClose?: () => void
  readonly onError?: (error: Error) => void
}

export interface MountedPopover extends MountedOverlay {
  readonly element: HTMLElement
  isOpen(): boolean
  open(): void
  close(): void
  toggle(): void
}

export interface MenuItem {
  readonly id: string
  readonly label: string
  /**
   * Items with the same group sit together, with a line between one group and the next. The
   * group's heading, if it has one, is `groupLabels[group]` in the menu's options.
   */
  readonly group?: string | undefined
  /** A destructive command, in the danger ink. */
  readonly danger?: boolean | undefined
  /**
   * Makes the item a tick box, for a menu where several can be picked. Its row shows the check
   * circle of a check box, an empty ring until it is ticked, and choosing it leaves the menu
   * open for the next (see `closeAfterPick`). Every row of a menu with a tick box keeps the
   * circle's slot, so the words line up. A menu where one thing is picked has no tick boxes: it
   * says which is chosen in the item's `note`.
   */
  readonly checked?: boolean | undefined
  /** Quiet words at the trailing edge: a shortcut or a value. */
  readonly note?: string | undefined
  /**
   * How what the item names is doing, such as a device that is online
   * (`module-choice-status-v1`). Hubble draws a dot in the tone before the label, and the text
   * at the trailing edge, after the note, unless the tone is healthy.
   */
  readonly status?:
    | {
        readonly tone: 'healthy' | 'attention' | 'failure' | 'off' | 'simulated'
        readonly text: string
      }
    | undefined
  /** Why the item cannot be chosen now. It stays reachable and the reason is its note. */
  readonly disabledReason?: string | undefined
  /**
   * More words the menu's search finds the item by, beside its label: a router's own salvo by
   * its number. Read only in a menu with a `search`.
   */
  readonly searchText?: string | undefined
  /**
   * In a menu with a `search`, shown whatever is typed, after the items that match: a command
   * such as "New salvo" or "Rename". Such items stand at the menu's end, in their order, with
   * nothing typed too, so they do not move when typing starts. Read only in a menu with a
   * `search`.
   */
  readonly alwaysShown?: boolean | undefined
  readonly onSelect?: () => void
}

/**
 * A search field as the menu's first row, for a menu of many items: Hubble's own search field,
 * with its clear button. The keyboard is in it when the menu opens, and what is typed narrows
 * the menu to the items that match, as the page's own list of the same items would.
 */
export interface MenuSearch {
  /** The field's name for assistive technology: "Search salvos". */
  readonly label: string
  /** Quiet words in the empty field. Default: the label. */
  readonly placeholder?: string | undefined
  /**
   * Whether an item matches what is typed, which is trimmed and never empty. Given, it replaces
   * the default: the item's `label` or its `searchText` holds the text, both NFKC-normalised,
   * in any case.
   */
  readonly match?: ((item: MenuItem, text: string) => boolean) | undefined
}

export interface MenuOptions {
  /** The button the menu belongs to. A press, Down, Enter or Space opens it. */
  readonly anchor: HTMLElement
  /** A function is read each time the menu opens, after a tick box changes and on `update()`. */
  readonly items: readonly MenuItem[] | (() => readonly MenuItem[])
  /** A heading for a group, by the group's name. A group without one has only its line. */
  readonly groupLabels?: Readonly<Record<string, string>>
  /** The menu's name. Default: the anchor's own name. */
  readonly label?: string | undefined
  /** Which edge of the anchor it lines up with. Default `start`. */
  readonly align?: 'start' | 'end' | undefined
  /**
   * Ticking a tick box closes the menu, as choosing a command does, and focus goes back to the
   * button: for a menu where several can be picked but one usually is. Taking a tick off leaves
   * the menu open. Default: the menu stays open after either.
   */
  readonly closeAfterPick?: boolean | undefined
  /**
   * A search field as the menu's first row (see `MenuSearch`). Typing goes to the field, also
   * with the keyboard on a row (where the resting pointer puts it): a character, an Option one
   * too, Backspace and Delete, and Space while something is typed on the row the resting pointer
   * lit. Space on a row the arrow keys reached chooses it, or ticks a tick box, as Space on any
   * row does with nothing typed; Enter on a row chooses that row. The menu keeps its width while it narrows,
   * and, where it would move its top (over its button, or pushed up from the window's foot), its
   * height, so the field stays where it opened. Down moves to
   * the first row and Up from it returns to the field; Enter in the field chooses the first
   * match that can be chosen while something is typed (that row is lit meanwhile); Escape with
   * text clears it, and Escape in the empty field closes the menu with focus back on its
   * button. A group's heading shows only while the group has a match. With no match, a quiet
   * "No matches for '…'" stands where the matches would, with the `alwaysShown` items under
   * it. Default: no search.
   */
  readonly search?: MenuSearch | undefined
  /** Runs after the item's own `onSelect`. */
  readonly onSelect?: (id: string) => void
  readonly onError?: (error: Error) => void
}

/** A column a Columns menu offers to keep when its group is folded. */
export interface ColumnsMenuColumn {
  /** The column's ID, as the group's `columns` and `collapsedColumnIds` name it. */
  readonly id: string
  /** The column's name, as its heading says it. */
  readonly label: string
  /** Quiet words at the row's trailing edge. */
  readonly note?: string | undefined
  /** Why it cannot be ticked or unticked now. It stays in the menu with the reason. */
  readonly disabledReason?: string | undefined
}

export interface ColumnsMenuOptions {
  /** The toolbar button the menu belongs to: a quiet button that says "Columns". */
  readonly anchor: HTMLElement
  /** The columns the menu offers, in the order it lists them. A function is read on each open. */
  readonly columns: readonly ColumnsMenuColumn[] | (() => readonly ColumnsMenuColumn[])
  /** The IDs the group keeps when folded now: the group's `collapsedColumnIds`. */
  readonly kept: () => readonly string[]
  /**
   * A tick changed: the IDs the group keeps when folded from now on. Those the menu does not
   * offer (a column always kept, such as "All") stay first as they were; the ticked ones follow
   * in the menu's order. Show it at once and save it: the menu reads `kept` again for its ticks.
   */
  readonly onChange: (kept: readonly string[]) => void
  /** The heading over the ticks. Default "Show when folded". */
  readonly heading?: string | undefined
  /** The menu's name. Default "Columns". */
  readonly label?: string | undefined
  readonly align?: 'start' | 'end' | undefined
  readonly onError?: (error: Error) => void
}

export interface MountedMenu extends MountedOverlay {
  readonly element: HTMLElement
  isOpen(): boolean
  /** With a point, the menu opens there: a row's own menu, from a secondary press. */
  open(point?: { readonly x: number; readonly y: number }): void
  close(): void
  toggle(): void
}
