// Brings this repository's copy of the page kit up to a Hubble checkout.
//
// Hubble owns the page kit (module-page-kit-v1): each group there has a manifest
// (apps/hubble-desktop/src/renderer/module-page-kit/kN-<slug>.kit.json) that lists its marks,
// mounts and validator checks, and a contract file that says what a module hands a mount.
// This script copies the contracts into the SDK and writes the two lists made from the
// manifests: the SDK's marks and the validator's data. Nothing else here knows the kit's parts.
//
// Usage: node scripts/sync-page-kit.mjs <hubble-checkout> [--check]
// --check writes nothing and fails when a file here differs from what it would write.
import { readFile, readdir, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const KIT = "apps/hubble-desktop/src/renderer/module-page-kit";
const CONTRACTS = "packages/module-sdk/src/page-kit-contracts";
const MARKS = "packages/module-sdk/src/page-kit-marks.ts";
const DATA = "packages/module-tools/src/page-kit-data.mjs";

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
 * Checks whose pattern asks about the whole project, not one file: the grid is marked in the
 * page's HTML and mounted from its code.
 */
const PROJECT_WIDE = ["kit-sheet-not-marked"];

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
  return {
    groups: groups.map((group) => group.group),
    marks: groups.flatMap((group) => group.marks).length + GENERATED.length,
    checks: groups.flatMap((group) => group.validator).length,
    contracts: contracts.map(({ name }) => name),
    changed,
    // A contract Hubble no longer has is reported, never deleted here.
    stale,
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
  if (flag === "--check" && (result.changed.length || result.stale.length))
    process.exit(1);
}
