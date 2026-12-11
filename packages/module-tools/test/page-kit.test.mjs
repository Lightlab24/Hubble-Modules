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
  PAGE_KIT_FEATURE,
  PAGE_KIT_MARKS,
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
