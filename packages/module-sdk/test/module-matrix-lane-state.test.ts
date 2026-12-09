import { expect, it } from "vitest";
import {
  ModuleFeedbackAppearanceSchema,
  ModuleMatrixFieldSchema,
  ModuleMatrixLaneStateSchema,
  moduleMatrixColumnActionId,
} from "../src/matrix.js";

it("lets a module say what only it knows about its lane", () => {
  const lane = {
    summary: "Active camera: CAM 2",
    warning: "FS-HDR 2 offline",
    attention: "1 unit offline",
  };
  expect(ModuleFeedbackAppearanceSchema.parse({ lane }).lane).toEqual(lane);
  expect(ModuleFeedbackAppearanceSchema.parse({ lane: null }).lane).toBeNull();
  expect(
    ModuleMatrixLaneStateSchema.safeParse({ attention: "x".repeat(41) })
      .success,
  ).toBe(false);
  expect(
    ModuleMatrixLaneStateSchema.safeParse({ summary: "x".repeat(81) }).success,
  ).toBe(false);
  expect(ModuleMatrixLaneStateSchema.safeParse({ warning: " " }).success).toBe(
    false,
  );
  expect(
    moduleMatrixColumnActionId("4d5c4a0e-7c1c-4f0c-9d5e-0f5a2f8f7a11"),
  ).toBe("column-4d5c4a0e-7c1c-4f0c-9d5e-0f5a2f8f7a11");
});

it("lets a module mark a cell stale or not sent, with the reason", () => {
  const cells = (cell: object) =>
    ModuleFeedbackAppearanceSchema.safeParse({
      cells: { "module.transform": { color: null, ...cell } },
    });
  expect(cells({ notSent: true, stale: true }).success).toBe(true);
  expect(cells({ notSent: { waitingFor: "FS-HDR 2" } }).success).toBe(true);
  expect(cells({ stale: { reason: "FS-HDR 2 is offline" } }).success).toBe(
    true,
  );
  expect(cells({ notSent: { waitingFor: "" } }).success).toBe(false);
  expect(cells({ stale: { reason: "x".repeat(81) } }).success).toBe(false);
  expect(cells({ stale: "offline" }).success).toBe(false);
});

it("lets a field say the module supplies its value", () => {
  const field = {
    id: "module.reading",
    label: "Reading",
    type: "text",
    default: "",
  };
  expect(ModuleMatrixFieldSchema.parse(field).readOnly).toBeUndefined();
  expect(
    ModuleMatrixFieldSchema.parse({ ...field, readOnly: true }).readOnly,
  ).toBe(true);
  expect(
    ModuleMatrixFieldSchema.safeParse({ ...field, readOnly: "yes" }).success,
  ).toBe(false);
});
