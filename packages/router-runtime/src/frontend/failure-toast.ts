import { showToast } from "@hubble/module-sdk/controls";

/** What went wrong, without the "Error:" a thrown error puts in front of its message. */
export function failureReason(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.replace(/^(?:[A-Z][A-Za-z]*)?Error:\s*/u, "").trim();
}

/** The reason as a sentence, with one full stop however the device worded it. */
export function sentence(text: string): string {
  return /[.!?]$/u.test(text) ? text : `${text}.`;
}

/**
 * Shows a failure in Hubble's own toast. "What wasn't done: why" becomes the toast's title and
 * its detail line; a message with no colon is the title alone.
 */
export function showFailure(message: string): void {
  const text = message.replace(/^(?:[A-Z][A-Za-z]*)?Error:\s*/u, "").trim();
  const split = text.indexOf(": ");
  const title = split === -1 ? text : text.slice(0, split);
  const detail = split === -1 ? undefined : text.slice(split + 2).trim();
  void showToast({
    kind: "failure",
    title: title === "" ? "Something went wrong" : title,
    ...(detail ? { message: detail } : {}),
  }).catch((error: unknown) => {
    console.error(text, error);
  });
}

/** Says what was just done, with Undo for five seconds (and ⌘Z while it shows). */
export function showUndo(title: string, undo: () => void): void {
  void showToast({ title, undo }).catch((error: unknown) => {
    console.error(title, error);
  });
}
