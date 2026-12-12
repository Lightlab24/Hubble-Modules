import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  contractBases,
  marksSource,
  spreadsheetDrift,
} from "../scripts/sync-page-kit.mjs";

const sdk = await readFile(
  new URL("../packages/module-sdk/src/spreadsheet-controls.ts", import.meta.url),
  "utf8",
);

// Hubble's module-spreadsheet/contract.ts as it stands with the multi-choice cell's
// closeAfterPick (Hubble d7af223d) and the sheet's selection read (router-kit-pieces 34c2820e),
// cut to what the sync compares.
const hubble = `
import type { SheetCellEditControls, SheetCellMultiChoiceOptions, SheetSelectionControls, SheetTextSizeControls, SheetToolbarOptions } from '../module-page-kit/k5-sheet.contract.js'
export { SHEET_ATTRIBUTES, SHEET_PROPERTIES, sheetChoicesValue, sheetChosenValues } from '../module-page-kit/k5-sheet.contract.js'
export type {
  SheetCellEditing,
  SheetCellEditor,
  SheetCellMultiChoiceKind,
  SheetCellMultiChoiceOptions,
  SheetChoiceDetails,
  SheetEditEnd,
  SheetEditStart,
  SheetTextSizeMetrics,
} from '../module-page-kit/k5-sheet.contract.js'
export interface SpreadsheetChoice extends SheetChoiceDetails {
  readonly value: string
}
export interface SpreadsheetCell extends SheetCellStates, SheetCellMultiChoiceOptions {
  readonly value: string
}
export interface SpreadsheetControlsOptions extends SheetControlsOptions {
  readonly root: HTMLElement
}
export interface SpreadsheetControls
  extends SheetTextSizeControls, SheetCellEditControls, SheetSelectionControls {
  refresh(): void
}
export interface SpreadsheetToolbarOptions extends SheetToolbarOptions {
  readonly root: HTMLElement
}
export interface SpreadsheetToolbar extends SpreadsheetResizeControls {
  pickReference(reference: string): boolean
}
`;

test("reads the contract interfaces an interface extends, over several lines too", () => {
  assert.deepEqual(contractBases(hubble), {
    SpreadsheetChoice: ["SheetChoiceDetails"],
    SpreadsheetCell: ["SheetCellMultiChoiceOptions", "SheetCellStates"],
    SpreadsheetControlsOptions: ["SheetControlsOptions"],
    SpreadsheetControls: [
      "SheetCellEditControls",
      "SheetSelectionControls",
      "SheetTextSizeControls",
    ],
    SpreadsheetToolbarOptions: ["SheetToolbarOptions"],
  });
  assert.deepEqual(contractBases(sdk), contractBases(hubble));
});

test("the SDK's spreadsheet types match Hubble's contract", () => {
  assert.deepEqual(spreadsheetDrift(hubble, sdk), []);
});

test("names an interface that stops extending a contract interface, and a lost re-export", () => {
  const behind = sdk
    .replace(/SpreadsheetControls\s+extends\s+[^{]+\{/u, "SpreadsheetControls {")
    .replace(/\n\s*SheetEditEnd,/u, "");
  const problems = spreadsheetDrift(hubble, behind);
  assert.equal(problems.length, 2, problems.join("\n"));
  assert.match(
    problems[0],
    /SpreadsheetControls does not extend SheetCellEditControls, SheetSelectionControls, SheetTextSizeControls/u,
  );
  assert.match(problems[1], /SheetEditEnd is not re-exported/u);
});

test("refuses a property that is both the page's and Hubble's", () => {
  const group = (extra) => ({
    group: "k5-sheet",
    marks: ["data-hubble-sheet"],
    mounts: [],
    validator: [],
    ...extra,
  });
  assert.doesNotMatch(
    marksSource([group({ hostProperties: ["sheet-text-size"] })]),
    /--hubble-sheet-text-size/u,
  );
  assert.throws(
    () =>
      marksSource([
        group({
          moduleProperties: ["sheet-text-size"],
          hostProperties: ["sheet-text-size"],
        }),
      ]),
    /both a module property and a host property/u,
  );
});
