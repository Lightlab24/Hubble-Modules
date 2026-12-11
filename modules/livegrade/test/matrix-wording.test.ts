import { expect, it, vi } from "vitest";
import type { ModuleState } from "@hubble/module-sdk";
import { LiveGradeSelectSlotActionDefinitionSchema } from "../src/config.js";
import { LiveGradeActionExecutor } from "../src/livegrade-action-executor.js";
import {
  LiveGradeConnectionError,
  type LiveGradeConnectionManagerContract,
} from "../src/livegrade-connection-manager.js";
import {
  liveGradeMatrixAction,
  liveGradeMatrixFeedback,
  liveGradeUnavailableReason,
} from "../src/matrix.js";

const state: ModuleState = {
  phase: "ready",
  message: null,
  observedAt: "2026-12-10T10:00:00.000Z",
  values: {},
};
const slots = [
  { position: 1, menuTitle: "LOOK A" },
  { position: 3, menuTitle: "LOOK C" },
];
function observe(
  fields: Record<string, unknown>,
  phase: string,
  hostFeatures?: readonly string[],
) {
  return liveGradeMatrixFeedback({
    state,
    events: new Map(),
    data: new Map([
      [
        "driver.snapshots",
        [
          {
            applications: [
              { application: "7", phase, slots: phase === "ready" ? slots : [] },
            ],
          },
        ],
      ],
    ]),
    feedback: new Map(),
    fields: fields as never,
    settings: { generation: 7 },
    hostFeatures,
  });
}
const row = (slotId: string) => ({
  actionId: "row",
  values: { "module.application": "7", slotId, sequence: null },
});

it("keeps a slot's name, marked stale, while its application cannot be reached", () => {
  const marks = ["module-matrix-cell-states-v1"];
  expect(observe(row("LOOK C"), "ready", marks).appearance?.cells).toEqual({
    slotId: { label: "3 — LOOK C", color: null },
  });
  expect(observe(row("LOOK C"), "not-running", marks).appearance?.cells).toEqual({
    slotId: {
      label: "3 — LOOK C",
      color: null,
      stale: { reason: "LiveGrade 7 is not running" },
    },
  });
  // A Hubble that would refuse the mark still gets the name.
  expect(observe(row("LOOK C"), "permission-required").appearance?.cells).toEqual({
    slotId: { label: "3 — LOOK C", color: null },
  });
  // A name never seen is not invented.
  expect(observe(row("LOOK Z"), "not-running", marks).appearance?.cells).toEqual({});
  // Reachable again and the slot is gone: so is the name, now and after.
  expect(
    liveGradeMatrixFeedback({
      state,
      events: new Map(),
      data: new Map([
        [
          "driver.snapshots",
          [{ applications: [{ application: "7", phase: "ready", slots: [slots[0]] }] }],
        ],
      ]),
      feedback: new Map(),
      fields: row("LOOK C") as never,
      settings: { generation: 7 },
    }).appearance?.cells,
  ).toEqual({});
  expect(observe(row("LOOK C"), "not-running", marks).appearance?.cells).toEqual({});
});

it("gives a row the time of the last change, so an unchanged probe republishes nothing", () => {
  expect(observe(row("LOOK A"), "ready")).toEqual(observe(row("LOOK A"), "ready"));
  expect(observe(row("LOOK A"), "ready").observedAt).toBe(state.observedAt);
});

it("says on the lane when the column's application cannot be reached", () => {
  const lanes = ["module-matrix-summary-v1"];
  const column = { actionId: "column-abc", actionColumnId: "abc" };
  expect(observe(column, "ready", lanes).appearance).toEqual({ lane: null });
  expect(observe(column, "not-running", lanes).appearance).toEqual({
    lane: { attention: "LiveGrade 7 not running" },
  });
  expect(observe(column, "permission-required", lanes).appearance).toEqual({
    lane: { attention: "Accessibility access needed" },
  });
});

it("says why the slot list is empty, one sentence per cause", () => {
  expect(liveGradeUnavailableReason("7", "ready")).toBeNull();
  expect(liveGradeUnavailableReason("7", "not-running")).toBe(
    "LiveGrade 7 is not running. Open it, or type a slot name.",
  );
  expect(liveGradeUnavailableReason("pro6", "permission-required")).toBe(
    "Hubble needs Accessibility access. Allow it in System Settings > Privacy & Security > Accessibility.",
  );
  expect(liveGradeUnavailableReason("frontier", "menu-unavailable")).toBe(
    "LiveGrade Frontier has no slot menu right now. Open a project in it, or type a slot name.",
  );
});

it("says which of a letter and a position disagree", () => {
  expect(() =>
    liveGradeMatrixAction(
      { values: { slotId: "C", sequence: 5 } },
      { generation: 6 },
    ),
  ).toThrow('Slot "C" is position 3, but Menu Position says 5. Clear one of them.');
});

it.each([
  ["livegrade_slot_not_found", 'No slot "LOOK Z" in LiveGrade 7. Check the row\'s Slot / Query.'],
  [
    "livegrade_slot_ambiguous",
    '"LOOK Z" matches more than one slot in LiveGrade 7. Type the full name or the menu position.',
  ],
  ["livegrade_slot_mismatch", "LiveGrade 7 changed its slots. Press again."],
  ["livegrade_not_running", "LiveGrade 7 is not running. Open it."],
  [
    "livegrade_application_ambiguous",
    "More than one copy of LiveGrade 7 is running. Quit all but one.",
  ],
] as const)("names the application and the slot for %s", async (code, errorMessage) => {
  const manager = {
    selectSlot: vi.fn(() => Promise.reject(new LiveGradeConnectionError(code, "raw"))),
  } as unknown as LiveGradeConnectionManagerContract;
  const result = await new LiveGradeActionExecutor(manager).execute(
    LiveGradeSelectSlotActionDefinitionSchema.parse({
      actionId: "row",
      interaction: "press",
      actionColumnId: "22222222-2222-4222-8222-222222222222",
      type: "livegrade.select-slot",
      connectionId: "11111111-1111-4111-8111-111111111111",
      enabled: true,
      application: "7",
      assignmentMode: "manual",
      sequence: null,
      slotId: "LOOK Z",
    }),
    {
      executionId: "33333333-3333-4333-8333-333333333333",
      buttonNumber: "1" as never,
      interaction: "press",
      wrap: true,
      signal: new AbortController().signal,
    },
  );
  expect(result).toMatchObject({ outcome: "failure", errorMessage });
});
