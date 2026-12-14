import { describe, expect, it } from "vitest";
import { ModuleDocumentValueSchema } from "@hubble/module-sdk";
import module from "../src/index.js";
import manifest from "../src/manifest.js";
import { defaultDocument, DOCUMENT_ID, DOCUMENT_VERSION, migrateMonitorDocument, validateDocument, type MonitorDocument } from "../src/model.js";

const monitor = (id: string, name: string) => ({ id, values: { name, enabled: "TRUE", host: "10.0.0.5", port: "18181", whenInUse: "wait" } });
/** A list as version 1 (the installed module, before the page kit) saved it: the text size and sizes in pixels as drawn. */
const saved = (textSize: number | undefined, widths: Record<string, number> = {}, rowHeights: Record<string, number> = {}) =>
  ({
    version: 1,
    monitors: [monitor("a", "Grade 1"), monitor("b", "Client")],
    view: { ...(textSize === undefined ? {} : { textSize }), widths, rowHeights },
  }) as MonitorDocument;
const migrate = (value: unknown) => migrateMonitorDocument({ id: DOCUMENT_ID, fromVersion: 1, toVersion: DOCUMENT_VERSION, value });

/** Hubble's sheet text size when a list has none of its own (the kit's `metrics().baseTextSize`). */
const HUBBLE_TEXT_SIZE = 12;
/** What version 1 drew (origin/main's ui-grid.ts): `--grid-text-size` of `textSize ?? 13` px, widths and rows at their own px. */
const version1Drew = (view: MonitorDocument["view"]) => ({ text: view.textSize ?? 13, widths: view.widths, rowHeights: view.rowHeights });
/** What version 2 draws: Hubble's sheet at `textSize`, or its own size with none, widths and rows at their own px. */
const version2Draws = (view: MonitorDocument["view"]) => ({ text: view.textSize ?? HUBBLE_TEXT_SIZE, widths: view.widths, rowHeights: view.rowHeights });

describe("moving to Hubble's sheet text size (version 1 to 2)", () => {
  it("draws the text at the size version 1 drew: a saved size stays, and a list with none keeps version 1's 13", () => {
    for (const size of [9, 10, 12, 13, 14, 16, 18, 20, 24, undefined]) {
      const before = saved(size);
      expect(version2Draws(migrate(before).view).text).toBe(version1Drew(before.view).text);
    }
    expect([9, 12, 13, 18, 24, undefined].map((size) => migrate(saved(size)).view.textSize)).toEqual([9, 12, 13, 18, 24, 13]);
  });

  it("keeps each saved width and row height as it was drawn, kept only inside the sizes a list accepts", () => {
    const before = saved(18, { name: 150, host: 220, status: 700 }, { a: 60, b: 160 });
    const next = migrate(before);
    expect(version2Draws(next.view)).toEqual(version1Drew(before.view));
    expect(next.view).toEqual({ textSize: 18, widths: { name: 150, host: 220, status: 700 }, rowHeights: { a: 60, b: 160 } });
    // Version 1 accepted the same sizes; a value outside them (hand-edited) is kept at the nearest one.
    expect(migrate(saved(13, { name: 40, host: 900 }, { a: 20, b: 250 })).view).toEqual({
      textSize: 13,
      widths: { name: 60, host: 800 },
      rowHeights: { a: 28, b: 200 },
    });
    expect(migrate(saved(undefined)).view).toEqual({ textSize: 13, widths: {}, rowHeights: {} });
  });

  it("keeps every monitor, its identity, its values and their order, and never changes the document it is given", () => {
    const before = saved(20, { host: 180 });
    const copy = structuredClone(before);
    const next = migrate(before);
    expect(before).toEqual(copy);
    expect(next.monitors).toEqual(copy.monitors);
    expect(next.version).toBe(1);
    expect(() => validateDocument(next)).not.toThrow();
  });

  it("is the module's own hook, declared on the list, and refuses a version or document it does not know", async () => {
    const definition = manifest.documents!.find((document) => document.id === DOCUMENT_ID)!;
    expect(definition).toMatchObject({ version: 2, migrate: true });
    expect(manifest.host.requiredFeatures).toContain("module-document-migrations-v1");
    expect(await module.migrateDocument!({ id: DOCUMENT_ID, fromVersion: 1, toVersion: 2, value: ModuleDocumentValueSchema.parse(saved(16)) })).toEqual(
      migrate(saved(16)),
    );
    expect(() => migrateMonitorDocument({ id: DOCUMENT_ID, fromVersion: 2, toVersion: 2, value: saved(16) })).toThrow();
    expect(() => migrateMonitorDocument({ id: DOCUMENT_ID, fromVersion: 0, toVersion: 2, value: saved(16) })).toThrow();
    expect(() => migrateMonitorDocument({ id: "other", fromVersion: 1, toVersion: 2, value: saved(16) })).toThrow();
  });

  it("a new list has no text size of its own, and an exported, migrated list imports and exports again unchanged", () => {
    expect(defaultDocument().view).toEqual({ widths: {}, rowHeights: {} });
    expect(definitionDefault()).toEqual(defaultDocument());
    const migrated = migrate(saved(18, { name: 200 }, { a: 44 }));
    const exported = JSON.stringify(ModuleDocumentValueSchema.parse(migrated));
    const imported = validateDocument(JSON.parse(exported));
    expect(imported).toEqual(migrated);
    expect(JSON.stringify(ModuleDocumentValueSchema.parse(imported))).toBe(exported);
  });
});

function definitionDefault() {
  return manifest.documents!.find((document) => document.id === DOCUMENT_ID)!.defaultValue;
}
