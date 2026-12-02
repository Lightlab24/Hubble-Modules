import { expect, it } from "vitest";
import {
  ModuleFieldsSchema,
  ModuleManifestSchema,
  moduleFieldsUseBlankNumbers,
  validateModuleFields,
} from "../src/index.js";

const limit = {
  id: "sourceLimit",
  label: "Sources to load",
  type: "number" as const,
  required: true,
  default: 65536,
  min: 1,
  max: 65536,
  integer: true,
  blank: { value: 65536, label: "Max" },
};

const manifest = (extra: object, features: string[]) => ({
  formatVersion: 1,
  apiVersion: 1,
  id: "blank-number-example",
  name: "Blank number example",
  version: "1.0.0",
  entry: "module.mjs",
  files: ["module.mjs"],
  host: { minimumVersion: "2.0.18", requiredFeatures: features },
  configVersion: 1,
  capabilities: [],
  settings: [],
  actions: [],
  feedback: [],
  ...extra,
});

it("accepts a number field that says what an empty box means, and still saves a number", () => {
  expect(ModuleFieldsSchema.parse([limit])).toEqual([limit]);
  expect(moduleFieldsUseBlankNumbers([limit])).toBe(true);
  expect(moduleFieldsUseBlankNumbers([{ ...limit, blank: undefined }])).toBe(
    false,
  );
  // The value stays a required number: an empty box is the form's drawing of `value`.
  expect(() => validateModuleFields([limit], { sourceLimit: 65536 })).not.toThrow();
  expect(() => validateModuleFields([limit], { sourceLimit: 152 })).not.toThrow();
  expect(() => validateModuleFields([limit], { sourceLimit: null })).toThrow();
});

const detected = {
  id: "sourceLimit",
  label: "Sources to load",
  type: "number" as const,
  required: false,
  default: null,
  min: 1,
  max: 65536,
  blank: { label: "Max" },
};

it("names the empty box of an optional number that saves no value", () => {
  expect(ModuleFieldsSchema.parse([detected])).toEqual([detected]);
  expect(moduleFieldsUseBlankNumbers([detected])).toBe(true);
  expect(() => validateModuleFields([detected], { sourceLimit: null })).not.toThrow();
  expect(() => validateModuleFields([detected], { sourceLimit: 40 })).not.toThrow();
});

it("refuses an empty-box number the field does not allow, or one with nothing to draw", () => {
  const issue = (field: object) =>
    ModuleFieldsSchema.safeParse([field]).error?.issues[0]?.message;
  expect(issue({ ...limit, blank: { value: 70000, label: "Max" } })).toBe(
    "The number an empty box saves must be one the field allows",
  );
  expect(issue({ ...limit, blank: { value: 1.5, label: "Half" } })).toBe(
    "The number an empty box saves must be one the field allows",
  );
  expect(issue({ ...limit, blank: { label: "Max" } })).toBe(
    "A required number needs the number its empty box saves",
  );
  expect(issue({ ...detected, blank: { value: 65536, label: "Max" } })).toBe(
    "A number field that saves empty as no value cannot also save a number for it",
  );
  expect(issue({ ...limit, default: 1, stepper: { step: 1 } })).toBe(
    "A slider or stepper has no empty box to give a meaning",
  );
  expect(
    ModuleFieldsSchema.safeParse([{ ...limit, blank: { value: 1, label: "" } }])
      .success,
  ).toBe(false);
});

it("needs module-number-blank-v1, and grid cells may not use it", () => {
  const messages = (extra: object, features: string[]) =>
    ModuleManifestSchema.safeParse(manifest(extra, features)).error?.issues.map(
      ({ message }) => message,
    ) ?? [];
  expect(
    messages({ settings: [limit] }, ["module-fields-v2"]),
  ).toContain(
    "A number field that says what empty means requires module-number-blank-v1",
  );
  expect(
    messages({ settings: [limit] }, [
      "module-fields-v2",
      "module-number-blank-v1",
    ]),
  ).toEqual([]);
  expect(
    messages(
      {
        actions: [
          {
            id: "load",
            label: "Load",
            description: "Load",
            fields: [limit],
            completion: "local",
            timeoutMs: 1000,
          },
        ],
      },
      ["module-fields-v2", "module-number-blank-v1"],
    ),
  ).toContain(
    "A number field cannot say what empty means in action or feedback fields",
  );
  // Column settings and a page's controls are forms, so they may.
  expect(
    messages(
      {
        pages: [
          {
            id: "limits",
            label: "Limits",
            sections: [
              {
                type: "controls",
                id: "limits",
                label: "Limits",
                fields: [limit],
              },
            ],
          },
        ],
      },
      [
        "module-fields-v2",
        "module-number-blank-v1",
        "module-pages-v1",
        "module-controls-v1",
      ],
    ).filter((message) => /empty/u.test(message)),
  ).toEqual([]);
});
