// The SDK's spreadsheet types are written by hand; the sheet's contract file is Hubble's, copied
// as it is by scripts/sync-page-kit.mjs. These tests fail when the SDK stops extending a contract
// interface or stops re-exporting a contract name, so the two never drift apart unnoticed. The
// sync script's own check compares the same with a Hubble checkout.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import * as sheetContract from "../src/page-kit-contracts/k5-sheet.contract.js";
import { PAGE_KIT_MODULE_PROPERTIES } from "../src/page-kit-marks.js";
import * as spreadsheet from "../src/spreadsheet-controls.js";
import type {
  SheetCellEditControls,
  SheetCellEditing,
  SheetCellEditor,
  SheetCellMultiChoiceOptions,
  SheetCellStates,
  SheetControlsOptions,
  SheetEditEnd,
  SheetEditStart,
  SheetSelectionControls,
  SheetTextSizeControls,
  SheetTextSizeMetrics,
  SheetToolbarOptions,
  SpreadsheetCell,
  SpreadsheetControls,
  SpreadsheetControlsOptions,
  SpreadsheetSheetsOptions,
  SpreadsheetToolbarOptions,
} from "../src/spreadsheet-controls.js";

const read = (file: string) =>
  readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
const contract = read("page-kit-contracts/k5-sheet.contract.ts");
const sdk = read("spreadsheet-controls.ts");

/** `interface Name extends A, B {` → the `Sheet…` names it extends. */
function bases(source: string): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const match of source.matchAll(
    /\binterface\s+(\w+)\s+extends\s+([^{]+)\{/gu,
  ))
    found.set(
      match[1]!,
      match[2]!
        .split(",")
        .map((name) => name.trim())
        .filter((name) => /^Sheet\w+$/u.test(name)),
    );
  return found;
}

/** What each SDK interface takes from the contract, as Hubble's module-spreadsheet/contract.ts does. */
const EXTENDS: Record<string, readonly string[]> = {
  SpreadsheetCell: ["SheetCellStates", "SheetCellMultiChoiceOptions"],
  SpreadsheetControlsOptions: ["SheetControlsOptions"],
  SpreadsheetControls: [
    "SheetTextSizeControls",
    "SheetCellEditControls",
    "SheetSelectionControls",
  ],
  SpreadsheetToolbarOptions: ["SheetToolbarOptions"],
};

it("extends every contract interface Hubble's spreadsheet types extend", () => {
  const ours = bases(sdk);
  for (const [name, wanted] of Object.entries(EXTENDS))
    expect(ours.get(name) ?? [], name).toEqual(
      expect.arrayContaining([...wanted]),
    );
});

/** `Sheet…Options` the contract's own methods take as an argument, such as `editCell`'s. */
function argumentOptions(source: string): Set<string> {
  return new Set(
    [...source.matchAll(/\b\w+\(([^()]*)\)\s*:/gu)].flatMap((call) =>
      [...call[1]!.matchAll(/:\s*(Sheet\w+Options)\b/gu)].map((match) => match[1]!),
    ),
  );
}

it("leaves no controls or options interface of the contract unextended", () => {
  // A new `Sheet…Controls` or `Sheet…Options` in a synced contract is something a mount
  // returns or takes: the SDK's interface must extend it, and EXTENDS above must name it. An
  // options bag one of the contract's own methods takes (editCell's SheetEditCellOptions) comes
  // with that method, which the SDK's interface extends: it is re-exported (the test below), as
  // Hubble's contract re-exports it, not extended.
  const taken = argumentOptions(contract);
  expect(taken).toEqual(new Set(["SheetEditCellOptions"]));
  const declared = [
    ...contract.matchAll(/export interface (Sheet\w+(?:Controls|Options))\b/gu),
  ]
    .map((match) => match[1]!)
    .filter((name) => !taken.has(name));
  expect(declared.length).toBeGreaterThan(0);
  const extended = new Set([...bases(sdk).values()].flat());
  const named = new Set(Object.values(EXTENDS).flat());
  for (const name of declared) {
    expect(extended.has(name), `${name} is extended`).toBe(true);
    expect(named.has(name), `${name} is in EXTENDS`).toBe(true);
  }
});

it("re-exports the contract's values and types from spreadsheet-controls", () => {
  expect(spreadsheet.SHEET_ATTRIBUTES).toBe(sheetContract.SHEET_ATTRIBUTES);
  expect(spreadsheet.SHEET_PROPERTIES).toBe(sheetContract.SHEET_PROPERTIES);
  const exported = new Set(
    [
      ...sdk.matchAll(
        /export\s+(?:type\s+)?\{([^}]*)\}\s*from\s*"\.\/page-kit-contracts\/k5-sheet\.contract\.js"/gu,
      ),
    ].flatMap((match) => match[1]!.split(",").map((name) => name.trim())),
  );
  const declared = [
    ...contract.matchAll(/export (?:const|interface|type) (\w+)/gu),
  ].map((match) => match[1]!);
  for (const name of declared)
    expect(exported.has(name), `${name} is re-exported`).toBe(true);
});

it("never offers a property Hubble writes on the sheet as one a page may set", () => {
  const moduleProperties: readonly string[] = PAGE_KIT_MODULE_PROPERTIES;
  for (const name of Object.values(sheetContract.SHEET_PROPERTIES))
    expect(moduleProperties).not.toContain(name);
  expect(moduleProperties).not.toContain("--hubble-sheet-text-size");
});

// Checked by `pnpm typecheck`: an SDK interface that loses a contract member no longer
// satisfies it, and a type no longer re-exported fails the import above.
type Satisfies<A, B> = [A] extends [B] ? true : false;
const satisfied: [
  Satisfies<SpreadsheetCell, SheetCellStates>,
  Satisfies<SpreadsheetCell, SheetCellMultiChoiceOptions>,
  Satisfies<SpreadsheetControlsOptions, SheetControlsOptions>,
  Satisfies<SpreadsheetControls, SheetTextSizeControls>,
  Satisfies<SpreadsheetControls, SheetCellEditControls>,
  Satisfies<SpreadsheetControls, SheetSelectionControls>,
  Satisfies<SpreadsheetToolbarOptions, SheetToolbarOptions>,
] = [true, true, true, true, true, true, true];
const editors: readonly SheetCellEditor[] = ["text", "choices", "color"];
type Reexported =
  | SheetCellEditing
  | SheetEditEnd
  | SheetEditStart
  | SheetTextSizeMetrics;

it("types the editor and text-size options a page passes to the mount", () => {
  expect(satisfied.every(Boolean)).toBe(true);
  const seen: Reexported[] = [];
  const options: Pick<
    SpreadsheetControlsOptions,
    "textSize" | "onEditStart" | "onEditEnd" | "cellEditor"
  > = {
    cellEditor: true,
    textSize: 14,
    onEditStart: (start) => void seen.push(start),
    onEditEnd: (end) => void seen.push(end),
  };
  const address = { rowId: "r", columnId: "c" };
  options.onEditStart?.({ address, by: editors[0]!, was: "a", text: "a" });
  options.onEditEnd?.({
    address,
    by: "text",
    was: "a",
    text: "b",
    how: "commit",
    reported: true,
  });
  expect(seen).toHaveLength(2);
  const toolbar: Pick<SpreadsheetToolbarOptions, "sheet"> = {
    sheet: [] as HTMLElement[],
  };
  expect(toolbar.sheet).toEqual([]);
});

// SpreadsheetSheetsOptions is written by hand and extends no contract interface, so neither the
// tests above nor the sync script's check see a field Hubble adds to it. The root typecheck does:
// a field missing here is an excess property below.
it("types the sheet bar's fewest sheets and reserved names, as Hubble's getState takes them", () => {
  const state: ReturnType<SpreadsheetSheetsOptions["getState"]> = {
    sheets: [{ id: "hdr", name: "HDR" }],
    activeSheetId: "hdr",
    counts: new Map(),
    minSheets: 0,
    reservedNames: ["Setup", "Master"],
  };
  expect(state.minSheets).toBe(0);
  expect(state.reservedNames).toEqual(["Setup", "Master"]);
});
