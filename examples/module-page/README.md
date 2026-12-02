# A module page in Hubble's layout

This is the page every module's own page should look like: header, toolbar, work area
and footer, with Hubble's look taken by name and Hubble's shared controls mounted in it.
Copy it as the start of a page of your own. The skill's
`references/page-layout.md` explains each part.

What it shows:

- The layout: one column that fills the window, where only the work area scrolls.
- Hubble's stylesheet linked in `ui/index.html`, and every colour and size in
  `src/frontend.css` written as `var(--hubble-…, fallback)`.
- A shared switch in the toolbar (`mountSwitch`, `layout: "inline"`).
- Errors as toasts (`showToast`) and a question before removing (`confirm`), neither of
  which moves the page.
- The three states of the work area: loading, empty, and rows.
- An edit that shows at once and is put back if the backend refuses it. The example
  holds five devices: add a sixth to see that.
- The footer saying what was saved.

It needs Hubble 2.1.0 or newer for the shared controls, runs one instance per workspace,
keeps its devices in memory and opens no connection. A real module keeps rows in a
portable document: see `examples/custom-spreadsheet`, which also puts the Button
Matrix's grid controls in the work area.

Use the kit's `module-tool.mjs build`, `test`, `validate` and `pack` on this folder.
`validate` reports no warnings for it.
