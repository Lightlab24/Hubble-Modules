// Brings this repository's copy of the page kit up to a Hubble checkout.
//
// Hubble owns the page kit (module-page-kit-v1): each group there has a manifest
// (apps/hubble-desktop/src/renderer/module-page-kit/kN-<slug>.kit.json) that lists its marks,
// mounts and validator checks, and a contract file that says what a module hands a mount.
// This script copies the contracts into the SDK and writes the two lists made from the
// manifests: the SDK's marks and the validator's data. Nothing else here knows the kit's parts.
//
// The SDK's own spreadsheet types (spreadsheet-controls.ts) are written by hand, so the script
// cannot write them; it compares them with Hubble's (module-spreadsheet/contract.ts) and fails
// when an SDK interface no longer extends a contract interface Hubble's extends, or a type Hubble
// re-exports from the contract is not re-exported here.
//
// Usage: node scripts/sync-page-kit.mjs <hubble-checkout> [--check]
// --check writes nothing and fails when a file here differs from what it would write.
// Either way it fails when the SDK's spreadsheet types have fallen behind the contract.
import { readFile, readdir, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const KIT = "apps/hubble-desktop/src/renderer/module-page-kit";
const CONTRACTS = "packages/module-sdk/src/page-kit-contracts";
const MARKS = "packages/module-sdk/src/page-kit-marks.ts";
const DATA = "packages/module-tools/src/page-kit-data.mjs";
/** Hubble's spreadsheet adapter contract, and the SDK's copy of it written by hand. */
const SPREADSHEET_CONTRACT =
  "apps/hubble-desktop/src/renderer/module-spreadsheet/contract.ts";
const SDK_SPREADSHEET = "packages/module-sdk/src/spreadsheet-controls.ts";

/**
 * Marks Hubble drew before the kit, with module-buttons-v1, module-spreadsheet-cell-states-v1
 * and module-spreadsheet-lanes-v1. A page may use them without requiring the kit. The first two
 * are written by Hubble's builder and are in no manifest.
 */
const EARLIER = [
  "data-hubble-button",
  "data-hubble-count",
  "data-hubble-row",
  "data-hubble-column",
  "data-hubble-lane",
  "data-hubble-frozen",
  "data-hubble-cell-read-only",
  "data-hubble-cell-identifies",
  "data-hubble-cell-not-sent",
  "data-hubble-cell-stale",
  "data-hubble-cell-attention",
  "data-hubble-cell-invalid",
  "data-hubble-cell-status",
  "data-hubble-cell-status-text",
  "data-hubble-spreadsheet-row",
  "data-hubble-spreadsheet-selected",
  "data-hubble-spreadsheet-active",
  "data-hubble-spreadsheet-fill-preview",
  "data-hubble-spreadsheet-caret",
];
/** Marks in no manifest: Hubble's builder writes their rules itself. */
const GENERATED = ["data-hubble-button", "data-hubble-count"];

/**
 * Checks whose pattern asks about the whole project, not one file. None now: kit-sheet-not-marked
 * was one (a page that mounted sheet controls and marked any grid anywhere passed), and is now
 * asked of each grid's own tag.
 */
const PROJECT_WIDE = [];

export async function readKit(hubble) {
  const directory = path.join(hubble, KIT);
  const names = (await readdir(directory)).sort();
  const groups = [];
  for (const name of names.filter((item) => item.endsWith(".kit.json")))
    groups.push(JSON.parse(await readFile(path.join(directory, name), "utf8")));
  const contracts = [];
  for (const name of names.filter((item) => item.endsWith(".contract.ts")))
    contracts.push({
      name,
      text: await readFile(path.join(directory, name), "utf8"),
    });
  if (groups.length === 0) throw new Error(`No kit manifests in ${directory}`);
  return { groups, contracts };
}

const list = (items, indent = "  ") =>
  items.map((item) => `${indent}${JSON.stringify(item)},\n`).join("");

export function marksSource(groups) {
  const all = groups.flatMap((group) => group.marks);
  if (new Set(all).size !== all.length)
    throw new Error("A mark is in two manifests");
  // A property Hubble writes (hostProperties) is never one a page may set.
  const hostWritten = new Set(
    groups.flatMap((group) => group.hostProperties ?? []),
  );
  for (const group of groups)
    for (const name of group.moduleProperties ?? [])
      if (hostWritten.has(name))
        throw new Error(
          `--hubble-${name} is both a module property and a host property`,
        );
  return `// Written by scripts/sync-page-kit.mjs from Hubble's kit manifests. Do not edit.

/** Every mark of the page kit, by the group that draws it. */
export const PAGE_KIT_MARKS_BY_GROUP = {
${groups
  .map(
    (group) =>
      `  ${JSON.stringify(group.group)}: [\n${list(group.marks, "    ")}  ],\n`,
  )
  .join("")}} as const;

/**
 * Marks Hubble's builder draws for every group: a button, and the count on a button or a tab.
 * They came with module-buttons-v1, before the kit.
 */
export const PAGE_KIT_SHARED_MARKS = [
${list(GENERATED)}] as const;

/**
 * Marks only Hubble writes, on elements a mount or Hubble's own code creates. A page never
 * writes one and never styles one.
 */
export const PAGE_KIT_DRAWN_MARKS = [
${list(groups.flatMap((group) => group.drawn ?? []))}] as const;

/** Every mark Hubble draws on a module page: \`data-hubble-<piece>\` and its parts. */
export const PAGE_KIT_MARKS = [
  ...PAGE_KIT_SHARED_MARKS,
${groups
  .map((group) => `  ...PAGE_KIT_MARKS_BY_GROUP[${JSON.stringify(group.group)}],\n`)
  .join("")}] as const;

export type PageKitMark = (typeof PAGE_KIT_MARKS)[number];

/** The \`--hubble-<name>\` properties a page may set on a piece. Every other name is read only. */
export const PAGE_KIT_MODULE_PROPERTIES = [
${list(
  groups.flatMap((group) =>
    (group.moduleProperties ?? []).map((name) => `--hubble-${name}`),
  ),
)}] as const;

/** Every function of \`@hubble/module-sdk/page-kit\` that Hubble's bundle supplies. */
export const PAGE_KIT_MOUNTS = [
  "attachPage",
${list(groups.flatMap((group) => group.mounts))}] as const;
`;
}

export function dataSource(groups) {
  const checks = groups.flatMap((group) =>
    group.validator.map((check) => ({
      group: group.group,
      code: check.code,
      level: check.level,
      files: check.files,
      pattern: check.pattern,
      message: check.message,
      ...(PROJECT_WIDE.includes(check.code) ? { scope: "project" } : {}),
    })),
  );
  const codes = checks.map((check) => check.code);
  if (new Set(codes).size !== codes.length)
    throw new Error("A validator code is in two manifests");
  for (const check of checks) new RegExp(check.pattern, "u");
  return `// What the page kit is made of, for the validator (lint-page-kit.mjs).
//
// Written by scripts/sync-page-kit.mjs from the group manifests in Hubble
// (${KIT}/kN-*.kit.json): every mark, every mount,
// and each group's own checks. Do not edit: run the script when a manifest there changes.

/** The one feature a page requires for the whole kit. */
export const PAGE_KIT_FEATURE = "module-page-kit-v1";

/** The attribute that takes one element out of Hubble's look. Its value is the reason. */
export const PAGE_KIT_EXCEPTION = "data-hubble-own";

/**
 * Marks Hubble drew before the kit (module-buttons-v1, module-spreadsheet-cell-states-v1,
 * module-spreadsheet-lanes-v1). A page may use them without requiring the kit; on a Hubble
 * that has the kit their look wins all the same.
 */
export const PAGE_KIT_EARLIER_MARKS = [
${list(EARLIER)}];

/** Every mark of the kit: \`data-hubble-<piece>\` and \`data-hubble-<piece>-<part>\`. */
export const PAGE_KIT_MARKS = [
${groups
  .map((group) => `  // ${group.group}\n${list(group.marks)}`)
  .join("")}  // Hubble's builder, for every group
${list(GENERATED)}];

/** Marks only Hubble writes, on elements it creates. */
export const PAGE_KIT_DRAWN_MARKS = [
${list(groups.flatMap((group) => group.drawn ?? []))}];

/** Every function of \`@hubble/module-sdk/page-kit\`. */
export const PAGE_KIT_MOUNTS = [
  "attachPage",
${list(groups.flatMap((group) => group.mounts))}];

/**
 * The element under a mark whose look is Hubble's too, though it carries no mark: the cells
 * and rows of a table.
 */
export const PAGE_KIT_CHILD_PIECES = {
  "data-hubble-table": ["tr", "th", "td"],
};

/**
 * What a module decides on one mark besides \`PAGE_KIT_PLACEMENT\`, as the mark's manifest gives
 * it (\`pagePlacement\`): the overflow and heights of what a sheet scrolls in. Hubble's rules set
 * none of them there.
 */
export const PAGE_KIT_MARK_PLACEMENT = ${JSON.stringify(
  Object.assign({}, ...groups.map((group) => group.pagePlacement ?? {})),
  null,
  2,
)};

/** What a module decides for a piece. Every other property is Hubble's look. */
export const PAGE_KIT_PLACEMENT =
  /^(?:margin(?:-.+)?|position|inset(?:-.+)?|top|right|bottom|left|z-index|order|flex|flex-grow|flex-shrink|flex-basis|align-self|justify-self|grid-area|grid-column(?:-.+)?|grid-row(?:-.+)?|width|min-width|max-width|visibility)$/u;

/**
 * Each group's own checks, as its manifest's \`validator\` array gives them:
 * \`{ group, code, level, files, pattern, message }\`. \`files\` is extensions joined by \`|\`, and
 * \`pattern\` is the source of a regular expression tried on the text of each such file.
 * \`scope: "project"\` tries it on the file followed by every other source of the project.
 */
export const PAGE_KIT_GROUP_CHECKS = ${JSON.stringify(checks, null, 2)};
`;
}

/**
 * The contract interfaces (`Sheet…`) each interface of a TypeScript source extends:
 * `interface SpreadsheetControls extends SheetTextSizeControls, SheetCellEditControls {` gives
 * `{ SpreadsheetControls: ["SheetCellEditControls", "SheetTextSizeControls"] }`.
 */
export function contractBases(source) {
  const found = {};
  for (const match of source.matchAll(
    /\binterface\s+(\w+)\s+extends\s+([^{]+)\{/gu,
  )) {
    const bases = match[2]
      .split(",")
      .map((name) => name.trim())
      .filter((name) => /^Sheet\w+$/u.test(name));
    if (bases.length) found[match[1]] = bases.sort();
  }
  return found;
}

/** The names a source re-exports from the sheet's contract file (k5-sheet.contract). */
export function contractReexports(source) {
  const names = new Set();
  for (const match of source.matchAll(
    /export\s+(?:type\s+)?\{([^}]*)\}\s*from\s*["'][^"']*k5-sheet\.contract\.js["']/gu,
  ))
    for (const item of match[1].split(",")) {
      const name = item.trim().split(/\s+as\s+/u).pop();
      if (name) names.add(name);
    }
  return names;
}

/**
 * What the SDK's spreadsheet types lack that Hubble's have: a contract interface Hubble's
 * interface extends and the SDK's of the same name does not, or a contract name Hubble
 * re-exports and the SDK does not. Empty when they agree.
 */
export function spreadsheetDrift(hubbleSource, sdkSource) {
  const problems = [];
  const ours = contractBases(sdkSource);
  for (const [name, bases] of Object.entries(contractBases(hubbleSource))) {
    const missing = bases.filter((base) => !(ours[name] ?? []).includes(base));
    if (missing.length)
      problems.push(
        `${SDK_SPREADSHEET}: ${name} does not extend ${missing.join(", ")}, as Hubble's does`,
      );
  }
  const exported = contractReexports(sdkSource);
  for (const name of contractReexports(hubbleSource))
    if (!exported.has(name))
      problems.push(
        `${SDK_SPREADSHEET}: ${name} is not re-exported, as Hubble's contract re-exports it`,
      );
  return problems;
}

export async function syncPageKit(hubble, { check = false } = {}) {
  const { groups, contracts } = await readKit(hubble);
  const wanted = [
    [MARKS, marksSource(groups)],
    [DATA, dataSource(groups)],
    ...contracts.map(({ name, text }) => [path.join(CONTRACTS, name), text]),
  ];
  const kept = new Set(contracts.map(({ name }) => name));
  const stale = (
    await readdir(path.join(root, CONTRACTS)).catch(() => [])
  ).filter((name) => !kept.has(name));
  const changed = [];
  for (const [file, text] of wanted) {
    const target = path.join(root, file);
    const current = await readFile(target, "utf8").catch(() => null);
    if (current === text) continue;
    changed.push(file);
    if (check) continue;
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, text);
  }
  const sdk = spreadsheetDrift(
    await readFile(path.join(hubble, SPREADSHEET_CONTRACT), "utf8"),
    await readFile(path.join(root, SDK_SPREADSHEET), "utf8"),
  );
  return {
    groups: groups.map((group) => group.group),
    marks: groups.flatMap((group) => group.marks).length + GENERATED.length,
    checks: groups.flatMap((group) => group.validator).length,
    contracts: contracts.map(({ name }) => name),
    changed,
    // A contract Hubble no longer has is reported, never deleted here.
    stale,
    // What the SDK's hand-written spreadsheet types must change to match Hubble's.
    sdk,
  };
}

if (import.meta.url === new URL(process.argv[1], "file:").href) {
  const [hubble, flag] = process.argv.slice(2);
  if (!hubble || (flag && flag !== "--check")) {
    console.error("Usage: node scripts/sync-page-kit.mjs <hubble-checkout> [--check]");
    process.exit(2);
  }
  const result = await syncPageKit(path.resolve(hubble), {
    check: flag === "--check",
  });
  console.log(JSON.stringify(result, null, 2));
  if (result.sdk.length) process.exit(1);
  if (flag === "--check" && (result.changed.length || result.stale.length))
    process.exit(1);
}
