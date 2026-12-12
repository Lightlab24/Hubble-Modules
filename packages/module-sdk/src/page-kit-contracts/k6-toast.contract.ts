/**
 * What a module page hands to `showToast` and `confirm`, and what it gets back. This file
 * imports nothing, so the public SDK copies it as it is.
 */

/** One thing the operator can do about a failure, shown on its card. */
export interface ToastAction {
  /** A verb and its object: "Try again", "Open Status Log". */
  readonly label: string
  onPress(): void
  /** The card stays after this action is pressed. Without it the card leaves as the action runs. */
  readonly keepOpen?: boolean | undefined
}

export interface ToastOptions {
  /**
   * Nothing, or `neutral`: a plain pill. `success`: the pill with a tick. `failure`: the card
   * with a failure edge; several failures showing at once collapse into one card with a count.
   */
  readonly kind?: 'neutral' | 'success' | 'failure' | undefined
  /** What happened and where: "Couldn't send Gain to Device 2". */
  readonly title: string
  /** Why, and what happens next: "No answer after 3 s. The change is still marked Not sent." */
  readonly message?: string | undefined
  /**
   * Puts back what the page just did (module-page-toast-undo-v1). The toast shows Undo and
   * stays five seconds; while it shows, ⌘Z anywhere on the page outside typed text runs it
   * too, once, ahead of a grid's own undo.
   */
  readonly undo?: (() => void) | undefined
  /**
   * For a failure only: what the operator can do about it. The first is the outlined button
   * ("Try again"), the rest are quiet. A failure with an action stays until it is dismissed;
   * one with none fades after six seconds.
   */
  readonly actions?: readonly ToastAction[] | undefined
}

export interface ToastHandle {
  /** Takes the toast away now, as its close button does. Its Undo no longer runs. */
  dismiss(): void
}

export interface ConfirmOptions {
  readonly title: string
  readonly message?: string | undefined
  /**
   * What the action touches, one short line each ("Camera 3", "12 presets"), listed under the
   * message. A long list scrolls inside the dialog.
   */
  readonly details?: readonly string[] | undefined
  /**
   * The words on the confirming button. They repeat the verb in the title ("Delete camera").
   * Without them the button takes the title's first word, and "Confirm" only when the title
   * has no verb to take.
   */
  readonly confirmLabel?: string | undefined
  readonly cancelLabel?: string | undefined
  /** Shows the confirm button in the destructive style. */
  readonly danger?: boolean | undefined
  /**
   * How wide the dialog is, as a kit dialog's `size`: `normal` (380px) or `wide` (760px, for a
   * long `details` list or words that read as a review). Default `normal`.
   */
  readonly size?: 'normal' | 'wide' | undefined
}
