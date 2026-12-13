import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pageWarnings } from "../src/lint-project.mjs";

// What a page may not draw itself, on a project written to a temporary folder. Text only.
const pkg = { hubble: { frontend: { "ui/app.js": "src/frontend.ts" }, assets: ["ui/index.html"] } };
async function warnings(files) {
  const root = await mkdtemp(path.join(os.tmpdir(), "hubble-page-warnings-"));
  try {
    for (const [name, text] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(root, name)), { recursive: true });
      await writeFile(path.join(root, name), text);
    }
    return await pageWarnings(root, pkg);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
const PAGE = '<!doctype html><link rel="stylesheet" href="/api/module-controls/theme-v1.css"><main></main>';

test("a browser dialog is a warning, and a file's own alert function is not one", async () => {
  const called = await warnings({ "ui/index.html": PAGE, "src/frontend.ts": 'alert("Saved");\n' });
  assert.deepEqual(called.map((item) => [item.code, item.line]), [["page-native-dialog", 1]]);
  // Ping's watch.ts builds log alerts with a function named alert: that is not the browser's.
  const own = await warnings({
    "ui/index.html": PAGE,
    "src/watch.ts": 'function alert(level: string) {\n  return { level };\n}\nexport const lost = () => alert("warn");\n',
  });
  assert.deepEqual(own.map((item) => item.code), []);
  // The browser's own, called through window, still is, in a file with its own alert too.
  const both = await warnings({
    "ui/index.html": PAGE,
    "src/watch.ts": 'const alert = (text: string) => text;\nalert("x");\nwindow.confirm("Sure?");\n',
  });
  assert.deepEqual(both.map((item) => [item.code, item.line]), [["page-native-dialog", 3]]);
});
