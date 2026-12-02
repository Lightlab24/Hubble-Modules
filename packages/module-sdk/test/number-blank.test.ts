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

it("refuses an empty-box number the field does not allow, or one with nothing to draw", () => {
  const issue = (field: object) =>
    ModuleFieldsSchema.safeParse([field]).error?.issues[0]?.message;
  expect(issue({ ...limit, blank: { value: 70000, label: "Max" } })).toBe(
    "The number an empty box saves must be one the field allows",
  );
  expect(issue({ ...limit, blank: { value: 1.5, label: "Half" } })).toBe(
    "The number an empty box saves must be one the field allows",
  );
  expect(
    issue({ ...limit, required: false, default: null }),
  ).toBe(
    "A number field that can be saved empty cannot also say what empty means",
  );
  expect(issue({ ...limit, default: 1, stepper: { step: 1 } })).toBe(
    "A slider or stepper has no empty box to give a meaning",
  );
  expect(
    ModuleFieldsSchema.safeParse([{ ...limit, blank: { value: 1, label: "" } }])
      .success,
  ).toBe(false);
});

it("needs module-number-blank-v1, and only settings fields may use it", () => {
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
    "A number field can say what empty means in settings fields only",
  );
});
