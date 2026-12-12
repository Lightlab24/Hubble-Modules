import { describe, expect, it } from "vitest";
import { ModuleDocumentValueSchema } from "@hubble/module-sdk";
import module from "../src/index.js";
import manifest from "../src/manifest.js";
import { defaultDocument, DOCUMENT_ID, DOCUMENT_VERSION, migrateMonitorDocument, validateDocument, type MonitorDocument } from "../src/model.js";

const monitor = (id: string, name: string) => ({ id, values: { name, enabled: "TRUE", host: "10.0.0.5", port: "18181", whenInUse: "wait" } });
/** A list as version 1 saved it: the text size as the wrapper's scale, sizes before that scale. */
const saved = (textSize: number | undefined, widths: Record<string, number> = {}, rowHeights: Record<string, number> = {}) =>
  ({
    version: 1,
    monitors: [monitor("a", "Grade 1"), monitor("b", "Client")],
    view: { ...(textSize === undefined ? {} : { textSize }), widths, rowHeights },
  }) as MonitorDocument;
const migrate = (value: unknown) => migrateMonitorDocument({ id: DOCUMENT_ID, fromVersion: 1, toVersion: DOCUMENT_VERSION, value });

describe("moving off the zoom wrapper (version 1 to 2)", () => {
  it("keeps the text the operator saw: 12 × s / 13 in whole pixels, from 9 to 24, and the old default as no size", () => {
    const sizes = [9, 10, 12, 13, 14, 16, 18, 20, 24].map((size) => migrate(saved(size)).view.textSize);
    expect(sizes).toEqual([9, 9, 11, undefined, 13, 15, 17, 18, 22]);
    expect("textSize" in migrate(saved(13)).view).toBe(false);
    // A list saved before it had a size is at the old default, so it stays at Hubble's.
    expect(migrate(saved(undefined)).view).toEqual({ widths: {}, rowHeights: {} });
  });

  it("keeps each saved width and row height as wide and tall as it was drawn, inside the sizes a list accepts", () => {
    const next = migrate(saved(18, { name: 200, port: 70, status: 700 }, { a: 44, b: 160 }));
    // 18 / 13 of each, rounded: 200 → 277, 70 → 97; 700 → 969 is kept at 800, 160 → 222 at 200.
    expect(next.view).toEqual({ textSize: 17, widths: { name: 277, port: 97, status: 800 }, rowHeights: { a: 61, b: 200 } });
    const small = migrate(saved(9, { name: 70 }, { a: 38 }));
    // 9 / 13 of each: 70 → 48 is kept at 60, 38 → 26 at 28 (and drawn at Hubble's row, which is taller).
    expect(small.view).toEqual({ textSize: 9, widths: { name: 60 }, rowHeights: { a: 28 } });
    expect(migrate(saved(13, { name: 211 }, { a: 50 })).view).toEqual({ widths: { name: 211 }, rowHeights: { a: 50 } });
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
