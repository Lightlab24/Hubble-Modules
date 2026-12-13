import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  cssRules,
  failOnPageKitErrors,
  pageKitErrors,
  pageKitFindings,
} from "../src/lint-page-kit.mjs";
import {
  PAGE_KIT_DRAWN_MARKS,
  PAGE_KIT_EARLIER_MARKS,
  PAGE_KIT_FEATURE,
  PAGE_KIT_GROUP_CHECKS,
  PAGE_KIT_MARKS,
  PAGE_KIT_MOUNTS,
} from "../src/page-kit-data.mjs";

// The page kit's checks, on a project written to a temporary folder. Text only: nothing in
// the project is built or run.
const THEME = '<link rel="stylesheet" href="/api/module-controls/theme-v1.css">';
const pkg = {
  hubble: { frontend: { page: "src/frontend.ts" }, assets: ["ui/index.html"] },
};
const requires = { host: { requiredFeatures: [PAGE_KIT_FEATURE] } };
const without = { host: { requiredFeatures: ["module-custom-pages-v1"] } };

async function project(files) {
  const root = await mkdtemp(path.join(os.tmpdir(), "hubble-page-kit-"));
  for (const [name, text] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, name)), { recursive: true });
    await writeFile(path.join(root, name), text);
  }
  return root;
}
async function check(files, manifest = requires) {
  const root = await project(files);
  try {
    return await pageKitFindings(root, pkg, manifest);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
const codes = (findings, level) =>
  findings
    .filter((item) => level === undefined || item.level === level)
    .map((item) => item.code)
    .sort();

const PAGE = `<!doctype html>${THEME}<link rel="stylesheet" href="app.css">
<main>
  <button data-hubble-button="main" data-hubble-key="send">Send all</button>
  <span data-hubble-status data-tone="healthy">Connected</span>
</main>
<script type="module" src="app.js"></script>`;
const SCRIPT = `import { attachPage } from "@hubble/module-sdk/page-kit";
await attachPage({ root: document.querySelector("main") });
`;

test("a page that places Hubble's pieces and draws none of them passes", async () => {
  const findings = await check({
    "ui/index.html": PAGE,
    "src/frontend.ts": SCRIPT,
    "src/frontend.css": `main { display: grid; gap: 8px; }
[data-hubble-button] { margin-left: auto; min-width: 120px; order: 2; }
#send { grid-column: 2; }
.picture { background: var(--hubble-sheet); }`,
  });
  assert.deepEqual(findings, []);
  assert.doesNotThrow(() => failOnPageKitErrors(findings));
});

test("a sheet's scroller takes the page's overflow and heights, and keeps Hubble's look and stop", async () => {
  // One scroller per sheet is the page's layout: overflow and the heights are its to set there.
  const layout = await check({
    "ui/index.html": PAGE,
    "src/frontend.ts": SCRIPT,
    "src/frontend.css": `[data-hubble-sheet-scroll] { flex: 1 1 auto; min-height: 0; overflow: auto; }
.pane > [data-hubble-sheet-scroll] { overflow-x: hidden; max-height: 480px; }`,
  });
  assert.deepEqual(codes(layout), []);
  // Where a pan stops, the sheet's colour and its scrollbar are Hubble's, and no other mark takes
  // overflow or a height from the page by this.
  const look = await check({
    "ui/index.html": PAGE,
    "src/frontend.ts": SCRIPT,
    "src/frontend.css": `[data-hubble-sheet-scroll] { overscroll-behavior: auto; }
[data-hubble-sheet-scroll] { scrollbar-width: auto; background-color: black; }
[data-hubble-sheet] { overflow: auto; min-height: 0; }`,
  });
  const overrides = look.filter((item) => item.code === "kit-undeclared-override");
  assert.equal(overrides.length, 3);
  assert.match(overrides[0].message, /sets overscroll-behavior on data-hubble-sheet-scroll/u);
  assert.match(overrides[1].message, /sets scrollbar-width, background-color on data-hubble-sheet-scroll/u);
  assert.match(overrides[2].message, /sets overflow, min-height on data-hubble-sheet,/u);
});

test("look written for a kit mark is an error that names the properties and the mark", async () => {
  const findings = await check({
    "ui/index.html": PAGE,
    "src/frontend.ts": SCRIPT,
    "src/frontend.css": `.toolbar { display: flex; }
.toolbar > [data-hubble-button="main"]:hover,
.other { color: red; border-radius: 3px; margin: 0; }
@media (width > 600px) {
  [data-hubble-status]::before { background: lime; }
}
[data-hubble-list] .mine { color: var(--hubble-text); }`,
  });
  const overrides = findings.filter((item) => item.code === "kit-undeclared-override");
  assert.equal(overrides.length, 2);
  assert.equal(overrides[0].level, "error");
  assert.match(
    overrides[0].message,
    /^src\/frontend\.css:2 sets color, border-radius on data-hubble-button, which Hubble draws\./u,
  );
  assert.match(overrides[1].message, /^src\/frontend\.css:5 sets background on data-hubble-status/u);
  // Its own element inside one of Hubble's is the page's to draw.
  assert.equal(overrides.some((item) => item.line === 7), false);
  assert.throws(
    () => failOnPageKitErrors(findings, "example-module"),
    /example-module does not pass the page kit's checks:\n- \[kit-undeclared-override\]/u,
  );
});

test("the declared exception lets the page draw that element, and is listed with its reason", async () => {
  const findings = await check({
    "ui/index.html": PAGE.replace(
      "</main>",
      '<button data-hubble-button="quiet" data-hubble-key="still-1" data-hubble-own="A still: the picture is the button"></button></main>',
    ),
    "src/frontend.ts": SCRIPT,
    "src/frontend.css": `[data-hubble-button][data-hubble-own] { background: black; border-radius: 0; }
[data-hubble-own]:hover { transition: opacity var(--hubble-motion-control) var(--hubble-ease-out); animation: glow var(--hubble-motion-breathe) infinite; }
@keyframes glow { to { opacity: 0.5; } }`,
  });
  assert.deepEqual(codes(findings, "error"), []);
  const listed = findings.filter((item) => item.code === "kit-own-list");
  assert.equal(listed.length, 1);
  assert.equal(listed[0].level, "info");
  assert.match(
    listed[0].message,
    /^ui\/index\.html:5 declares an exception to Hubble's look: "A still: the picture is the button"\./u,
  );
});

test("an exception with no reason is an error, in markup and from code", async () => {
  const findings = await check({
    "ui/index.html": PAGE.replace(
      "</main>",
      '<div data-hubble-tag data-hubble-own></div><div data-hubble-tag data-hubble-own=""></div></main>',
    ),
    "src/frontend.ts": `${SCRIPT}
tile.setAttribute("data-hubble-own", "");
tile.setAttribute('data-hubble-own', 'drawn by the device');
for (const own of document.querySelectorAll("[data-hubble-own]")) own.remove();
const OWN = "data-hubble-own";
`,
  });
  const reasons = findings.filter((item) => item.code === "kit-own-reason");
  assert.deepEqual(
    reasons.map((item) => `${item.file}:${item.line}`),
    ["src/frontend.ts:4", "ui/index.html:5", "ui/index.html:5"],
  );
  assert.equal(reasons.every((item) => item.level === "error"), true);
  // Every declaration is listed; a selector and a bare name in code declare nothing.
  assert.equal(findings.filter((item) => item.code === "kit-own-list").length, 4);
});

test("!important, a layer and motion of the page's own are errors", async () => {
  const findings = await check({
    "ui/index.html": `${PAGE}<p style="color: red !important">x</p><style>.a { color: blue !important; }</style>`,
    "src/frontend.ts": `${SCRIPT}
row.style.setProperty("color", "red", "important");
row.style.cssText = "color: red !important";
`,
    "src/frontend.css": `/* a comment with !important and @layer in it */
@layer mine { .a { margin: 0; } }
.b { margin: 0 !important; }
.c { transition: color 200ms; }
.d { animation: spin 1s linear infinite; }
.e { transition: none; }
@keyframes spin { to { rotate: 1turn; } }`,
  });
  const at = (code) =>
    findings
      .filter((item) => item.code === code)
      .map((item) => `${item.file}:${item.line}`)
      .sort();
  assert.deepEqual(at("kit-important"), [
    "src/frontend.css:3",
    "src/frontend.ts:4",
    "src/frontend.ts:5",
    "ui/index.html:6",
    "ui/index.html:6",
  ]);
  assert.deepEqual(at("kit-layer"), ["src/frontend.css:2"]);
  assert.deepEqual(at("kit-motion"), [
    "src/frontend.css:4",
    "src/frontend.css:5",
    "src/frontend.css:7",
  ]);
  assert.equal(
    pageKitErrors(findings).length,
    at("kit-important").length + at("kit-layer").length + at("kit-motion").length,
  );
});

test("Hubble's stylesheet is linked first on every page", async () => {
  const late = await check({
    "ui/index.html": `<!doctype html><link rel="stylesheet" href="app.css">${THEME}<main></main>`,
    "src/frontend.ts": SCRIPT,
  });
  assert.deepEqual(codes(late, "error"), ["kit-theme-first"]);
  assert.match(late[0].message, /links a stylesheet of its own before Hubble's/u);
  const missing = await check({
    "ui/index.html": "<!doctype html><style>main { margin: 0; }</style><main></main>",
    "src/frontend.ts": SCRIPT,
  });
  assert.deepEqual(codes(missing, "error"), ["kit-theme-first"]);
  assert.match(missing[0].message, /does not link Hubble's stylesheet/u);
  // A link in a comment is not a link.
  const commented = await check({
    "ui/index.html": `<!doctype html><!-- ${THEME} --><link rel="stylesheet" href="app.css"><main></main>`,
    "src/frontend.ts": SCRIPT,
  });
  assert.deepEqual(codes(commented, "error"), ["kit-theme-first"]);
});

test("a fallback, a focusable piece with no key and a page that never attaches are warnings", async () => {
  const findings = await check({
    "ui/index.html": `<!doctype html>${THEME}<main>
<button data-hubble-button="main">Send</button>
<input data-hubble-field data-hubble-key="name">
<div data-hubble-tag tabindex="0">Tag</div>
<div data-hubble-tag>Not focusable</div>
</main>`,
    "src/frontend.ts": `if (!hubbleDrawsButtons()) document.body.classList.add("own-buttons");`,
    "src/frontend.css": `.x { color: var(--hubble-text, #dedede); margin: var(--hubble-space-2); }`,
  });
  assert.deepEqual(codes(findings, "error"), []);
  assert.deepEqual(codes(findings, "warning"), [
    "kit-fallback",
    "kit-fallback",
    "kit-focus-key",
    "kit-focus-key",
    "kit-no-attach",
  ]);
  assert.deepEqual(
    findings.filter((item) => item.code === "kit-focus-key").map((item) => item.line),
    [2, 4],
  );
  assert.doesNotThrow(() => failOnPageKitErrors(findings));
});

test("a page that uses the kit without requiring it gets that one error", async () => {
  const findings = await check(
    {
      "ui/index.html": PAGE,
      "src/frontend.ts": SCRIPT,
      "src/frontend.css": `[data-hubble-status] { color: red; } .b { margin: 0 !important; }`,
    },
    without,
  );
  assert.deepEqual(codes(findings, "error"), ["kit-not-required"]);
  assert.match(
    findings[0].message,
    /uses @hubble\/module-sdk\/page-kit, which is part of the page kit, and the module does not require it\. Add "module-page-kit-v1" to host\.requiredFeatures/u,
  );
  // What requiring it will ask is already said, as warnings.
  assert.deepEqual(codes(findings, "warning"), ["kit-important", "kit-undeclared-override"]);
});

test("an older page that uses nothing of the kit keeps passing", async () => {
  const older = {
    "ui/index.html": `<!doctype html><link rel="stylesheet" href="app.css"><button data-hubble-button="main">Send <span data-hubble-count>2</span></button>`,
    "src/frontend.ts": `document.documentElement.classList.toggle("own-buttons", !hubbleDrawsButtons());`,
    "src/frontend.css": `.a { transition: color 120ms; color: var(--hubble-text, #dedede) !important; }
[data-hubble-button] { border-radius: 3px; }`,
  };
  const findings = await check(older, without);
  assert.deepEqual(codes(findings, "error"), []);
  // The one thing it is told: Hubble now draws the button, so its own rule does nothing.
  assert.deepEqual(codes(findings), ["kit-undeclared-override"]);
  assert.equal(findings[0].level, "warning");
  // Unbuilt, with no manifest to read: the same.
  assert.deepEqual(codes(await check(older, null)), ["kit-undeclared-override"]);
});

test("a project with no page has nothing to check", async () => {
  const root = await project({ "src/main.ts": 'const a = "data-hubble-own";' });
  try {
    assert.deepEqual(await pageKitFindings(root, { hubble: {} }, requires), []);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("style rules are read through media queries, with comments and strings left alone", () => {
  const rules = cssRules(
    `a { color: red; }\n@media (width > 1px) {\n  b::before { content: "}"; }\n}\n@keyframes k { to { opacity: 0; } }`,
  );
  assert.deepEqual(
    rules.map((rule) => rule.prelude),
    ["a", "b::before", "@keyframes k"],
  );
  assert.equal(rules[1].body.trim(), 'content: "}";');
});

test("the marks are the kit's, each written as a mark", () => {
  assert.equal(new Set(PAGE_KIT_MARKS).size, PAGE_KIT_MARKS.length);
  for (const mark of PAGE_KIT_MARKS) assert.match(mark, /^data-hubble-[a-z0-9]+(?:-[a-z0-9]+)*$/u);
  for (const mark of ["data-hubble-key", "data-hubble-own", "data-hubble-button"])
    assert.ok(PAGE_KIT_MARKS.includes(mark), mark);
});

// --- The whole kit: every group's marks and checks -------------------------------------

const KIT_PAGE = (body) => ({
  "ui/index.html": `<!doctype html>${THEME}<link rel="stylesheet" href="app.css"><main>${body}</main>`,
  "src/frontend.ts": SCRIPT,
});

test("the cells and rows of a table Hubble draws are its pieces too", async () => {
  const table = `<table data-hubble-table><tr><th>Name</th></tr><tr><td>One</td></tr></table>`;
  const findings = await check({
    ...KIT_PAGE(table),
    "src/frontend.css": `
[data-hubble-table] td { padding: 2px; color: red; }
[data-hubble-table] tr.total > th { background: #222; }
table[data-hubble-table] tbody tr:hover { background: #111; }
[data-hubble-table] td.amount { width: 90px; }
[data-hubble-table] td[data-hubble-own] { color: red; }
[data-hubble-table-empty] td { color: red; }
.mine td { color: red; }`,
  });
  const overrides = findings.filter((item) => item.code === "kit-undeclared-override");
  assert.deepEqual(
    overrides.map((item) => [item.level, item.line]),
    [
      ["error", 2],
      ["error", 3],
      ["error", 4],
    ],
  );
  assert.match(overrides[0].message, /sets padding, color on td under data-hubble-table, which Hubble draws/u);
  assert.match(overrides[1].message, /on th under data-hubble-table/u);
  assert.match(overrides[2].message, /on tr under data-hubble-table/u);
});

test("an undeclared override fails a module that requires the kit and only warns one that does not", async () => {
  const files = {
    "ui/index.html": `<!doctype html>${THEME}<link rel="stylesheet" href="app.css"><main><table class="t"><tr data-hubble-row="1"><td data-hubble-column="a" data-hubble-cell-invalid>x</td></tr></table><button data-hubble-button="main">Send</button></main>`,
    "src/frontend.ts": `export const page = 1;`,
    "src/frontend.css": `[data-hubble-button] { background: red; }\n[data-hubble-cell-invalid] { outline: 1px solid red; }`,
  };
  const required = await check(files);
  assert.ok(codes(required, "error").includes("kit-undeclared-override"));
  assert.throws(() => failOnPageKitErrors(required, "hubble-test"), /kit-undeclared-override/u);
  // The same page, not yet migrated: the marks it uses came before the kit, so it is told
  // and still passes.
  const older = await check(files, without);
  assert.deepEqual(codes(older, "error"), []);
  assert.deepEqual(codes(older), ["kit-undeclared-override", "kit-undeclared-override"]);
  assert.ok(older.every((item) => item.level === "warning"));
  assert.doesNotThrow(() => failOnPageKitErrors(older));
});

test("a mark of any group needs the kit required, and a mark from before the kit does not", async () => {
  for (const mark of PAGE_KIT_MARKS) {
    const findings = await check(
      { "ui/index.html": `<!doctype html>${THEME}<main><div ${mark}>x</div></main>` },
      without,
    );
    assert.equal(
      codes(findings, "error").includes("kit-not-required"),
      !PAGE_KIT_EARLIER_MARKS.includes(mark),
      mark,
    );
  }
});

test("each group's checks are read from its manifest and find the mistake they name", async () => {
  // One mistake for each check, written the way a page would write it.
  const mistakes = {
    "kit-sets-hubble-name": [`src/frontend.css`, `.mine { --hubble-text: red; }`],
    "kit-status-no-words": ["ui/index.html", `<span data-hubble-status data-tone="failure"></span>`],
    "kit-tab-count-label": ["ui/index.html", `<button role="tab" data-hubble-count="12">Presets</button>`],
    "kit-tabs-choice-name": [
      "ui/index.html",
      `<div data-hubble-tabs-choice role="radiogroup"><button role="radio" aria-checked="true">Destinations</button></div>`,
    ],
    "kit-tabs-choice-role": [
      "ui/index.html",
      `<div data-hubble-tabs-choice aria-label="Show as"><button aria-pressed="true">Destinations</button></div>`,
    ],
    "kit-tag-no-words": ["ui/index.html", `<span data-hubble-tag data-tone="warning"></span>`],
    "kit-tag-pressable": ["ui/index.html", `<button data-hubble-tag>Offline</button>`],
    "kit-spinner-alone": ["ui/index.html", `<div><span data-hubble-spinner></span></div>`],
    "kit-own-checkbox": ["ui/index.html", `<input type="checkbox">`],
    "kit-own-radio": ["ui/index.html", `<input type="radio" name="start">`],
    "kit-icon-only-label": ["ui/index.html", `<button data-hubble-button="quiet" data-icon-only>+</button>`],
    "kit-busy-loading": ["ui/index.html", `<button data-hubble-button aria-busy="true" data-busy-verb="Loading">Send</button>`],
    "kit-own-spinner-in-button": ["ui/index.html", `<button data-hubble-button><span data-hubble-spinner></span>Send</button>`],
    "kit-busy-no-verb": ["ui/index.html", `<button data-hubble-button aria-busy="true">Send</button>`],
    "kit-own-dialog": ["ui/index.html", `<div role="dialog">Sure?</div>`],
    "kit-own-menu": ["ui/index.html", `<ul role="menu"></ul>`],
    "kit-own-tooltip": ["ui/index.html", `<span role="tooltip">Why</span>`],
    "kit-title-hint": ["ui/index.html", `<button data-hubble-button title="Reads again">Refresh</button>`],
    "kit-drawn-overlay-mark": ["src/frontend.css", `[data-hubble-menu-item] { margin: 0; }`],
    "kit-sheet-own-editor": ["src/frontend.css", `.cell-editor { margin: 0; }`],
    "kit-sheet-own-lane-header": [
      "src/frontend.css",
      `.grid thead th.lane-head { height: var(--hubble-lane-header-height); }`,
    ],
    "kit-sheet-not-marked": ["ui/index.html", `<table class="grid" aria-label="Cameras"></table>`],
    "kit-sheet-cell-look": ["src/frontend.css", `td[data-hubble-row] {\n  color: red;\n}`],
    "kit-sheet-empty-dash": ["ui/index.html", `<table><tr><td>—</td></tr></table>`],
    "kit-sheet-own-choice-list": ["src/sheet.ts", `list.setAttribute("role", "listbox");`],
    "kit-sheet-not-sent-fill": ["src/frontend.css", `td.changed { background: var(--hubble-not-sent-fill); }`],
    "kit-own-toast": ["src/frontend.css", `[data-hubble-toast] { margin: 0; }`],
    "kit-own-alert": ["ui/index.html", `<p role="alert">Failed</p>`],
    "kit-zoom-keys": ["src/keys.ts", `if (event.metaKey && event.key === "=") zoomIn();`],
    "kit-own-progress": ["ui/index.html", `<div role="progressbar"></div>`],
    "kit-table-not-table": ["ui/index.html", `<div data-hubble-table></div>`],
    "kit-progress-not-progress": ["ui/index.html", `<div data-hubble-progress></div>`],
    "kit-region-failed-mark": ["src/frontend.css", `[data-hubble-region-failed] > .rows { opacity: 0.5; }`],
    "kit-registers-hubble-name": [
      "src/frontend.css",
      `@property --hubble-sheet-text-size { syntax: "<length>"; inherits: true; initial-value: 12px; }`,
    ],
    "kit-sheet-text-size": ["src/frontend.css", `[data-hubble-sheet] td {\n  font-size: 14px;\n}`],
    "kit-sheet-scaled": ["src/frontend.css", `.sheet-scale { zoom: 1.2; }`],
    "kit-sheet-scaled-code": ["src/sheet.ts", `wrapper.style.zoom = String(size / 13);`],
    "kit-sheet-fixed-text": ["src/frontend.css", `.note { font-size: var(--hubble-sheet-cell-text-size); }`],
    "kit-sheet-tools-frame": ["src/frontend.css", `.hubble-spreadsheet-workbook-tools { border: 0; }`],
    "kit-sheet-editor-class": [
      "src/sheet.ts",
      `const typing = document.activeElement?.classList.contains("hubble-spreadsheet-cell-editor");`,
    ],
    "kit-sheet-synthetic-key": [
      "src/sheet.ts",
      `table.dispatchEvent(new KeyboardEvent("keydown", { key: "F2", bubbles: true }));`,
    ],
    "kit-sheet-zoom-not-kept": ["src/sheet.ts", `const view = await mountSpreadsheetViewport({ root, viewport });`],
    "kit-sheet-zoom-in-footer": [
      "ui/index.html",
      `<footer data-hubble-strip="footer"><span>Saved</span><span data-hubble-sheet-zoom></span></footer>`,
    ],
    "kit-sheet-own-zoom": ["src/sheet.ts", `zoomIn.setAttribute("aria-label", "Zoom in");`],
    "kit-sheet-synthetic-pinch": [
      "src/sheet.ts",
      `viewport.dispatchEvent(new WheelEvent("wheel", { ctrlKey: true, deltaY: -10 }));`,
    ],
    "kit-toast-placement": ["src/frontend.css", `.hubble-toasts { bottom: 60px; }`],
  };
  assert.deepEqual(
    PAGE_KIT_GROUP_CHECKS.map((item) => item.code).sort(),
    Object.keys(mistakes).sort(),
    "a check was added to or taken from a manifest: give it a mistake here",
  );
  for (const item of PAGE_KIT_GROUP_CHECKS) {
    const [file, text] = mistakes[item.code];
    const files = KIT_PAGE(file === "ui/index.html" ? text : "");
    if (file !== "ui/index.html") files[file] = text;
    const found = (await check(files)).filter((finding) => finding.code === item.code);
    assert.equal(found.length, 1, `${item.code} on ${text}`);
    assert.equal(found[0].level, item.level, item.code);
    assert.equal(found[0].file, file, item.code);
    assert.ok(found[0].message.endsWith(`. See skills/hubble-module-author/references/page-kit.md.`));
    assert.doesNotMatch(found[0].message, /\.\. See/u, item.code);
    // Not required, and nothing of the kit used: the page is told none of it.
    if (!/data-hubble-(?!button|count|row)/u.test(text) && item.code !== "kit-sheet-cell-look") {
      const older = await check(
        { "ui/index.html": `<!doctype html>${THEME}<main>${file === "ui/index.html" ? text : ""}</main>`, ...(file === "ui/index.html" ? {} : { [file]: text }) },
        without,
      );
      assert.deepEqual(codes(older, "error"), [], item.code);
    }
  }
});

test("a sheet that names itself and gives Hubble a slot for its zoom control is told nothing of zoom", async () => {
  const findings = await check({
    ...KIT_PAGE(`<div data-hubble-strip="footer"><span id="zoom"></span></div>`),
    "src/sheet.ts": [
      `const view = await mountSpreadsheetViewport({`,
      `  root: table,`,
      `  viewport: scroller,`,
      `  getFrozen: () => frozen,`,
      `  sheet: "cameras",`,
      `  zoomControl: document.querySelector("#zoom"),`,
      `  onZoom: (ratio, laid) => controls.refresh(),`,
      `});`,
      `view.zoomTo(1.5, { anchor: { x: 0, y: 0 } });`,
    ].join("\n"),
  });
  assert.deepEqual(
    findings.map((item) => item.code).filter((code) => /zoom|pinch|synthetic/u.test(code)),
    [],
  );
});

test("the sheet's text size is Hubble's to write, and a bar the toasts stay above is the page's to mark", async () => {
  const findings = await check({
    ...KIT_PAGE(`<footer data-hubble-toast-above>Take</footer>`),
    "src/sheet.ts": [
      `controls.setTextSize(14);`,
      `const row = controls.metrics().rowHeight;`,
      `cell.style.height = "var(--hubble-sheet-row-height)";`,
      `table.style.setProperty("--hubble-sheet-text-size", "14px");`,
      `CSS.registerProperty({ name: SHEET_PROPERTIES.textSize, syntax: "<length>", inherits: true });`,
    ].join("\n"),
    // One finding a check and file, so the contract's name is written in a file of its own.
    "src/size.ts": `table.style.setProperty(SHEET_PROPERTIES.textSize, "14px");`,
  });
  assert.deepEqual(
    findings
      .filter((item) => item.file.startsWith("src/s"))
      .map((item) => [item.file, item.code, item.line]),
    [
      ["src/sheet.ts", "kit-sets-hubble-name", 4],
      ["src/sheet.ts", "kit-registers-hubble-name", 5],
      ["src/size.ts", "kit-sets-hubble-name", 1],
    ],
  );
  assert.deepEqual(codes(findings).filter((code) => code.includes("toast")), []);
});

test("a group's check reads a tag across lines, skips comments, and finds a sheet marked in another file", async () => {
  const findings = await check({
    ...KIT_PAGE(`<!-- <div role="dialog"> was here -->
<button
  data-hubble-button="quiet"
  data-icon-only
>+</button>
<div data-hubble-sheet></div>`),
    "src/sheet.ts": `/* never role="menu" */\nawait mountSpreadsheetControls({ root });`,
  });
  assert.deepEqual(
    findings.filter((item) => item.code === "kit-icon-only-label").map((item) => item.line),
    [2],
  );
  for (const code of ["kit-own-dialog", "kit-own-menu", "kit-sheet-not-marked"])
    assert.ok(!codes(findings).includes(code), code);
});

test("the kit's own failed state and a sheet marked through SHEET_ATTRIBUTES are not flagged", async () => {
  // page-kit-strips.md's failed state, in markup and in JSX, is not a hand-written alert.
  const failed = await check({
    ...KIT_PAGE(`<template id="failed-state"><div id="failed" data-hubble-state="failed" role="alert">
  <div data-hubble-notice data-tone="failure"><strong data-hubble-notice-title>Could not open</strong></div>
</div></template>`),
    "src/view.tsx": `export const Failed = () => <div data-hubble-state="failed" role="alert">x</div>;`,
  });
  assert.ok(!codes(failed).includes("kit-own-alert"));
  // Any other alert in the same file still is, on its own line.
  const both = await check(
    KIT_PAGE(`<div data-hubble-state="failed" role="alert"></div>\n<p role="alert">Failed</p>`),
  );
  assert.deepEqual(
    both.filter((item) => item.code === "kit-own-alert").map((item) => item.line),
    [2],
  );
  // A grid marked on its own tag with the SDK's name for the mark, directly or through an alias.
  for (const mark of ["SHEET_ATTRIBUTES.sheet", "SHEET.sheet", 'SHEET["sheet"]'])
    assert.ok(
      !codes(
        await check({
          ...KIT_PAGE(""),
          "src/sheet.tsx": `import { SHEET_ATTRIBUTES } from "@hubble/module-sdk/page-kit";
const SHEET = SHEET_ATTRIBUTES;
export const Grid = () => <table {...{ [${mark}]: "" }} onKeyDown={(event) => keys(event)} role="grid" />;
await mountSpreadsheetControls({ root });`,
        }),
      ).includes("kit-sheet-not-marked"),
      mark,
    );
  // Importing the names without marking the grid is still the error.
  const unmarked = await check({
    ...KIT_PAGE(""),
    "src/sheet.tsx": `import { SHEET_ATTRIBUTES } from "@hubble/module-sdk/page-kit";
export const Grid = () => <table {...{ [SHEET_ATTRIBUTES.lane]: "" }} role="grid" />;
await mountSpreadsheetControls({ root });`,
  });
  assert.ok(codes(unmarked, "error").includes("kit-sheet-not-marked"));
});

test("each table or grid is asked for its own mark: one marked sheet does not pass another table", async () => {
  // A page that marks its sheet and writes a second table of its own (Cyanview's list of cameras
  // not set up by Hubble, Dec 12, 2026): the old check asked only whether the project marked any.
  const both = await check({
    ...KIT_PAGE(`<div data-hubble-sheet-scroll><table data-hubble-sheet role="grid" aria-label="Cameras"></table></div>`),
    "src/outside.js": `host.innerHTML = '<div class="hc-sheet"><table class="hc-grid" aria-label="Not set up by Hubble"></table></div>';
await mountSpreadsheetControls({ root });`,
  });
  assert.deepEqual(
    both.filter((item) => item.code === "kit-sheet-not-marked").map((item) => [item.level, item.file, item.line]),
    [["error", "src/outside.js", 1]],
  );
  // A mark on the box around the table is not the table's, and a scroller's mark is not a sheet's.
  for (const markup of [
    `<div data-hubble-sheet tabindex="0"><table class="grid" role="grid"></table></div>`,
    `<table data-hubble-sheet-scroll role="grid"></table>`,
    `<div role="grid" aria-label="Cameras"></div>`,
  ])
    assert.ok(codes(await check(KIT_PAGE(markup)), "error").includes("kit-sheet-not-marked"), markup);
  // Each mark a table may carry, on its own tag.
  for (const markup of [
    `<table data-hubble-table aria-label="Presets"></table>`,
    `<table data-hubble-table="stale" aria-label="Presets"></table>`,
    `<table class="stills" data-hubble-own="Device stills, one a cell"></table>`,
    `<table data-hubble-sheet role="grid"><tr><td role="gridcell" data-hubble-row="r" data-hubble-column="c">1</td></tr></table>`,
  ])
    assert.ok(!codes(await check(KIT_PAGE(markup))).includes("kit-sheet-not-marked"), markup);
});

test("a table or grid made in code is asked for its own mark too", async () => {
  // The check read tags only, so a table a script made with createElement, or a grid it named
  // with setAttribute("role", "grid"), passed with no mark at all (Dec 12, 2026).
  const notMarked = (findings) =>
    findings.filter((item) => item.code === "kit-sheet-not-marked").map((item) => [item.level, item.file, item.line]);
  const mistakes = {
    "src/grid.ts": `const table = document.createElement("table");
root.append(table);
await mountSpreadsheetControls({ root: table });`,
    "src/cells.js": `const grid = document.createElement('div');
grid.setAttribute('role', 'grid');`,
    "src/view.ts": `export function draw(view) {
  view.grid.role = "grid";
}`,
    // A scroller's mark is not a sheet's, and a mark on another element is not this one's.
    "src/scroll.js": `const box = document.createElement('div');
box.setAttribute('data-hubble-sheet', '');
const sheet = document.createElement('table');
sheet.setAttribute('data-hubble-sheet-scroll', '');`,
  };
  assert.deepEqual(notMarked(await check({ ...KIT_PAGE(""), ...mistakes })), [
    ["error", "src/cells.js", 2],
    ["error", "src/grid.ts", 1],
    ["error", "src/scroll.js", 3],
    ["error", "src/view.ts", 2],
  ]);
  // Each way a script may set the mark on the element it made, and the mark in a call's props.
  const marked = {
    "src/a.js": `const table = document.createElement("table");\ntable.setAttribute("data-hubble-sheet", "");`,
    "src/b.ts": `const table: HTMLTableElement = document.createElement('table');\ntable.dataset.hubbleTable = '';`,
    "src/c.ts": `import { SHEET_ATTRIBUTES } from "@hubble/module-sdk/page-kit";
const SHEET = SHEET_ATTRIBUTES;
const t = document.createElement("table") as HTMLTableElement;
t.setAttribute(SHEET.sheet, "");`,
    "src/d.js": `this.grid = document.createElement('div');
this.grid.setAttribute('role', 'grid');
this.grid.setAttribute('data-hubble-own', 'Device stills, one a cell');`,
    "src/e.js": `const view = React.createElement("table", { "data-hubble-sheet": "", role: "grid" });`,
    "src/f.js": `const stills = document.createElement('table');\nObject.assign(stills.dataset, { hubbleOwn: 'Device stills, one a cell' });`,
    // A cell's role is not the grid's.
    "src/g.js": `cell.setAttribute('role', 'gridcell');`,
  };
  assert.deepEqual(notMarked(await check({ ...KIT_PAGE(""), ...marked })), []);
});

test("a grid marked where the script found it, under an import's own name, or by a helper is marked", async () => {
  // Each of these was an error, which makes validate and pack refuse the module (Dec 12, 2026).
  const notMarked = (findings) =>
    findings.filter((item) => item.code === "kit-sheet-not-marked").map((item) => [item.level, item.file, item.line]);
  const marked = {
    ...KIT_PAGE(`<div id="grid" data-hubble-sheet></div><div data-hubble-table></div>`),
    // Marked in the page's markup; the script gives it its role.
    "src/a.js": `const grid = document.getElementById("grid");\ngrid.setAttribute("role", "grid");`,
    "src/b.js": `const grid = root.querySelector('#grid');\ngrid.role = 'grid';`,
    // Found by its own mark, by name or through the SDK's.
    "src/c.ts": `const sheet = document.querySelector("[data-hubble-sheet]");\nsheet.setAttribute("role", "grid");`,
    "src/d.ts": `import { SHEET_ATTRIBUTES } from "@hubble/module-sdk/page-kit";
const list = host.closest(\`[\${SHEET_ATTRIBUTES.sheet}]\`);
list.setAttribute("role", "grid");`,
    // SHEET_ATTRIBUTES imported under another name.
    "src/e.ts": `import { attachPage, SHEET_ATTRIBUTES as SHEET } from "@hubble/module-sdk/page-kit";
const table = document.createElement("table");
table.setAttribute(SHEET.sheet, "");`,
    // Marked by a function in the same file, in each way one is written.
    "src/f.js": `const markSheet = (element) => element.setAttribute("data-hubble-sheet", "");
const table = document.createElement("table");
markSheet(table);`,
    "src/g.ts": `function own(element: HTMLElement, reason: string) {
  element.setAttribute("data-hubble-own", reason);
}
const stills = document.createElement("div");
stills.setAttribute("role", "grid");
own(stills, "Device stills, one a cell");`,
    "src/h.js": `const markTable = function (table) { table.dataset.hubbleTable = ""; };
const table = document.createElement('table');
markTable(table);`,
  };
  assert.deepEqual(notMarked(await check(marked)), []);
  // Still mistakes: an id whose tag has no mark, a selector without the mark, a helper that sets
  // another mark, and a helper called with another element.
  const mistakes = {
    ...KIT_PAGE(`<div id="grid"></div><div id="sheet" data-hubble-sheet></div>`),
    "src/a.js": `const grid = document.getElementById("grid");\ngrid.setAttribute("role", "grid");`,
    "src/b.js": `const grid = document.querySelector(".grid");\ngrid.setAttribute("role", "grid");`,
    "src/c.js": `const scroller = (element) => element.setAttribute("data-hubble-sheet-scroll", "");
const table = document.createElement("table");
scroller(table);`,
    "src/d.js": `const markSheet = (element) => element.setAttribute("data-hubble-sheet", "");
const box = document.createElement("div");
markSheet(box);
const table = document.createElement("table");`,
  };
  assert.deepEqual(notMarked(await check(mistakes)), [
    ["error", "src/a.js", 2],
    ["error", "src/b.js", 2],
    ["error", "src/c.js", 2],
    ["error", "src/d.js", 4],
  ]);
});

test("a failed state written hidden in a region is an error, and one put in when it fails is not", async () => {
  const hidden = await check(
    KIT_PAGE(`<main data-hubble-region>
  <div data-hubble-region-content></div>
  <div id="failed" data-hubble-state="failed" role="alert" hidden>Could not open</div>
</main>`),
  );
  assert.deepEqual(
    hidden.filter((item) => item.code === "kit-failed-hidden").map((item) => [item.level, item.line]),
    [["error", 3]],
  );
  // In JSX, hidden from a value is the same mistake.
  const jsx = await check({
    ...KIT_PAGE(""),
    "src/view.tsx": `export const Failed = ({ ok }) => <div data-hubble-state="failed" hidden={ok}>x</div>;`,
  });
  assert.ok(codes(jsx, "error").includes("kit-failed-hidden"));
  // A failed state kept in a template, or one whose region is only aria-hidden, is fine.
  const fine = await check(
    KIT_PAGE(`<main data-hubble-region><div data-hubble-region-content aria-hidden="false"></div>
<template><div data-hubble-state="failed" role="alert">Could not open</div></template></main>`),
  );
  assert.ok(!codes(fine).includes("kit-failed-hidden"));
});

test("a class of Hubble's own named by a page is an error, in CSS and in code, hubble-copyable aside", async () => {
  const findings = await check({
    ...KIT_PAGE(""),
    "src/app.css": `#tools .hubble-spreadsheet-workbook-tools { border: 0 }
.hubble-copyable { user-select: text }
.mine { color: var(--hubble-text) }`,
    "src/grid.ts": `const EDITOR = ".hubble-spreadsheet-cell-editor";
document.activeElement?.closest(EDITOR);
cell.classList.add("hubble-copyable");
host.classList.contains("hubble-toasts");`,
  });
  const named = findings.filter((item) => item.code === "kit-hubble-class");
  assert.deepEqual(
    named.map((item) => [item.level, item.file, item.line]),
    [
      ["error", "src/app.css", 1],
      ["error", "src/grid.ts", 1],
      ["error", "src/grid.ts", 4],
    ],
  );
  assert.match(named[0].message, /\.hubble-spreadsheet-workbook-tools/u);
  assert.match(named[2].message, /\.hubble-toasts/u);
  // So validate, pack and submit refuse the page (owner decision 37, December 13, 2026).
  assert.equal(
    pageKitErrors(findings).filter((item) => item.code === "kit-hubble-class").length,
    3,
  );
});

test("Hubble's classes picked by attribute are an error too", async () => {
  const findings = await check({
    ...KIT_PAGE(""),
    "src/app.css": `.grid :where(button:not([class^="hubble-"], [data-hubble-button])) { font: inherit }
.grid [class*='hubble-menu'] { margin: 0 }
.grid [class~=hubble-toasts i] { order: 1 }
.grid [classes^="hubble-"], .grid [data-class^="hubble-"] { order: 2 }`,
  });
  const named = findings.filter((item) => item.code === "kit-hubble-class");
  assert.deepEqual(
    named.map((item) => [item.level, item.file, item.line]),
    [
      ["error", "src/app.css", 1],
      ["error", "src/app.css", 2],
      ["error", "src/app.css", 3],
    ],
  );
  assert.match(named[0].message, /\[class\^="hubble-"\]/u);
  assert.match(named[2].message, /\[class~=hubble-toasts i\]/u);
});

test("a page's files outside src and ui that its frontend imports are checked with it", async () => {
  const findings = await check({
    ...KIT_PAGE(""),
    "src/frontend.ts": `${SCRIPT}import { startPage } from "../shared/page.js";\nstartPage();\n`,
    // A shared package's page: TypeScript named by its built name, and the CSS it imports.
    "shared/page.tsx": `import "./page.css";\nexport { more } from "./more";\nexport const startPage = () => undefined;\n`,
    "shared/more.ts": `export const more = () => import("./late.js");\n`,
    "shared/late.ts": `export const late = 1;\n`,
    "shared/page.css": `.routing {\n  zoom: var(--routing-zoom);\n}\n`,
    // Not imported by the page, so not part of it.
    "shared/other.css": `.other { zoom: 2; }\n`,
    // A package by name is not followed.
    "node_modules/x/index.css": `.x { zoom: 2; }\n`,
  });
  const scaled = findings.filter((item) => item.code === "kit-sheet-scaled");
  assert.deepEqual(
    scaled.map((item) => [item.level, item.file, item.line]),
    [["error", "shared/page.css", 2]],
  );
});

test("a made-up gesture, pointer, wheel or key event sent to the page is a warning", async () => {
  const findings = await check({
    ...KIT_PAGE(""),
    "src/zoom.js": `const fire = (type, scale) => {
  const event = new Event(type, { cancelable: true });
  Object.defineProperty(event, "scale", { value: scale });
  sheet.viewport.dispatchEvent(event);
};
fire("gesturestart", 1);`,
    "src/press.ts": `cell.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));`,
    // A field told its own value changed is not made-up input.
    "src/search.ts": `search.dispatchEvent(new Event("input", { bubbles: true }));`,
    // An event made and never sent is not either.
    "src/test-only.ts": `const made = new KeyboardEvent("keydown", { key: "a" });`,
  });
  const made = findings.filter((item) => item.code === "kit-synthetic-input");
  assert.deepEqual(
    made.map((item) => [item.level, item.file, item.line]),
    [
      ["warning", "src/press.ts", 1],
      ["warning", "src/zoom.js", 6],
    ],
  );
  assert.match(made[1].message, /gesturestart/u);
  assert.match(made[0].message, /PointerEvent/u);
});

test("the validator's marks are the SDK's, and the SDK's entry supplies every mount", async () => {
  const sdk = await import("../../module-sdk/dist/page-kit.js");
  assert.deepEqual([...sdk.PAGE_KIT_MARKS].sort(), [...PAGE_KIT_MARKS].sort());
  assert.deepEqual([...sdk.PAGE_KIT_DRAWN_MARKS], PAGE_KIT_DRAWN_MARKS);
  assert.deepEqual([...sdk.PAGE_KIT_MOUNTS], PAGE_KIT_MOUNTS);
  for (const mount of PAGE_KIT_MOUNTS) assert.equal(typeof sdk[mount], "function", mount);
  assert.equal(sdk.MODULE_PAGE_KIT_FEATURE, PAGE_KIT_FEATURE);
  for (const mark of PAGE_KIT_EARLIER_MARKS) assert.ok(PAGE_KIT_MARKS.includes(mark), mark);
  // Every group is here: a manifest with no marks would be a group left out.
  assert.deepEqual(Object.keys(sdk.PAGE_KIT_MARKS_BY_GROUP), [
    "k1-foundation",
    "k2-strips",
    "k3-controls",
    "k4-overlays",
    "k5-sheet",
    "k6-toast",
    "k7-lists",
  ]);
});
