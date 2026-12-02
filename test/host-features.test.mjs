import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {
  MODULE_HOST_FEATURE_AREAS,
  MODULE_HOST_FEATURE_CATALOG,
  ModuleVersionSchema,
  moduleHostFeature,
  unknownModuleHostFeatures,
} from "../packages/module-sdk/dist/index.js";
import {
  hostFeaturesReference,
  hostFeaturesReferencePath,
} from "../scripts/generate-host-features-reference.mjs";

const root = path.resolve(import.meta.dirname, "..");
const references = path.join(root, "skills/hubble-module-author/references");
// A host feature name as it is written everywhere: module-…-vN or host-…-vN.
// A bundle such as module-spreadsheet-v1.js is a file Hubble serves, not a feature.
const featureName =
  /\b(?:module|host)-[a-z0-9]+(?:-[a-z0-9]+)*-v\d+\b(?!\.(?:js|css))/gu;
const known = new Set(MODULE_HOST_FEATURE_CATALOG.map((item) => item.id));

async function filesUnder(directory, keep) {
  const found = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (["node_modules", "dist", "artifacts"].includes(entry.name)) continue;
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) found.push(...(await filesUnder(file, keep)));
    else if (keep(file)) found.push(file);
  }
  return found;
}

test("every feature has one entry, a real version and a known area", () => {
  assert.equal(known.size, MODULE_HOST_FEATURE_CATALOG.length, "duplicate id");
  const areas = new Set(MODULE_HOST_FEATURE_AREAS.map(([area]) => area));
  for (const item of MODULE_HOST_FEATURE_CATALOG) {
    assert.match(item.id, /^(?:module|host)-[a-z0-9-]+-v\d+$/u, item.id);
    assert.doesNotThrow(() => ModuleVersionSchema.parse(item.since), item.id);
    assert.ok(areas.has(item.area), `${item.id}: unknown area ${item.area}`);
    assert.ok(item.summary.endsWith("."), `${item.id}: summary is a sentence`);
    assert.equal(moduleHostFeature(item.id), item);
  }
  assert.deepEqual(
    unknownModuleHostFeatures(["module-pages-v1", "module-pagez-v1"]),
    ["module-pagez-v1"],
  );
});

test("the skill's feature reference is generated from the SDK's list", async () => {
  assert.equal(
    await readFile(hostFeaturesReferencePath, "utf8"),
    hostFeaturesReference(),
    "Run: node scripts/generate-host-features-reference.mjs",
  );
});

test("each feature's reference really explains it", async () => {
  const missing = [];
  for (const item of MODULE_HOST_FEATURE_CATALOG) {
    const text = await readFile(
      path.join(references, item.reference),
      "utf8",
    ).catch(() => null);
    if (text === null) missing.push(`${item.id}: no ${item.reference}`);
    else if (!text.includes(item.id))
      missing.push(`${item.id}: not mentioned in ${item.reference}`);
  }
  assert.deepEqual(missing, []);
});

test("no guide, example, module or SDK source names a feature the SDK does not list", async () => {
  const text = (file) => /\.(?:md|ts|tsx|mts|mjs|js|json)$/u.test(file);
  const files = [
    ...(await filesUnder(path.join(root, "skills"), text)),
    ...(await filesUnder(path.join(root, "docs"), text)),
    ...(await filesUnder(path.join(root, "examples"), text)),
    ...(await filesUnder(path.join(root, "templates"), text)),
    ...(await filesUnder(path.join(root, "modules"), text)),
    ...(await filesUnder(path.join(root, "packages/module-sdk/src"), text)),
    ...(await filesUnder(path.join(root, "packages/module-tools/src"), text)),
  ];
  const unknown = new Map();
  for (const file of files)
    for (const name of (await readFile(file, "utf8")).match(featureName) ?? [])
      if (!known.has(name))
        unknown.set(name, [
          ...(unknown.get(name) ?? []),
          path.relative(root, file),
        ]);
  assert.deepEqual(Object.fromEntries(unknown), {});
});
