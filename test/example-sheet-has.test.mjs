// The examples are what authors copy. A :has() on a table that looks through every cell makes
// Chromium restyle the whole table on a change inside it once another :has() above it asks about
// the cells, so Hubble took that shape out of its own sheet rules (December 2026) and no example
// may teach it. The custom spreadsheet example turns its table's ring off while a cell is active
// from a mark it writes in onSelection instead.
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";

const root = path.resolve(import.meta.dirname, "..");
const examples = path.join(root, "examples");

async function cssFiles(directory) {
  const found = [];
  for (const item of await readdir(directory, { withFileTypes: true })) {
    const at = path.join(directory, item.name);
    if (item.isDirectory()) {
      if (item.name !== "node_modules" && item.name !== "dist")
        found.push(...(await cssFiles(at)));
    } else if (item.name.endsWith(".css")) found.push(at);
  }
  return found;
}

test("no example asks a :has() of the active cell for its focus ring", async () => {
  const offenders = [];
  for (const file of await cssFiles(examples)) {
    const source = await readFile(file, "utf8");
    if (/:focus-visible:has\([^)]*data-hubble-spreadsheet-active/u.test(source))
      offenders.push(path.relative(root, file));
  }
  assert.deepEqual(offenders, []);
});

test("the custom spreadsheet example writes the mark its ring rule reads", async () => {
  const example = path.join(examples, "custom-spreadsheet/src");
  const css = await readFile(path.join(example, "frontend.css"), "utf8");
  const page = await readFile(path.join(example, "frontend.ts"), "utf8");
  assert.match(
    css,
    /table\[data-patch-active\]:focus-visible\s*\{\s*outline:\s*none;/u,
  );
  assert.match(
    page,
    /onSelection\([^)]*\)\s*\{[^}]*toggleAttribute\("data-patch-active"/u,
  );
  assert.match(page, /removeAttribute\("data-patch-active"\)/u);
});
