/** A page's save refused because another page saved the workspace after this one read it. */
export const staleDraftMessage = 'Configuration changed in another editor. Your draft is retained; refresh before saving.';
export const isStaleDraft = (error: unknown) => error instanceof Error && error.message.includes('changed in another editor');
/** A page's save refused because another project was opened after this page read its plan. The page reads the open project again. */
export const projectChangedMessage = 'Another project was opened. This page is showing it now.';
export const isProjectChanged = (error: unknown) => error instanceof Error && error.message.includes('Another project was opened');
