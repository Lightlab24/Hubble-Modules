import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type {
  ModuleContext,
  ModuleFeedback,
  ModuleFeedbackSubscription,
} from "@hubble/module-sdk";
import { MatrixFeedback } from "../src/matrix-feedback.js";
import type { TslReceiver } from "../src/receiver.js";

const column = randomUUID(),
  otherColumn = randomUUID();
const settings = {
  indicationEnabled: true,
  programFlag: 2,
  redFields: ["text"],
  cycleMs: 2000,
};
function request(
  actionType: string,
  actionColumnId = column,
): ModuleFeedbackSubscription {
  return {
    id: "matrix",
    fields: {
      actionId: actionColumnId,
      actionColumnId,
      settings,
      values: {
        enabled: true,
        actionType,
        tallyAddress: 1,
        tallyScreen: 0,
        glowCycleMs: 0,
      },
    },
  };
}
function harness(
  runtimeDirectory?: string,
  modules?: ModuleContext["modules"],
  hostFeatures?: readonly string[],
) {
  let fresh = true,
    active = true,
    protocol = "3.1";
  const values: ModuleFeedback[] = [];
  const receiver = {
    health: () => ({ phase: "listening" }),
    // A display that was heard and is no longer fresh, as the receiver keeps it.
    lost: () => (fresh ? undefined : { sourceAddress: "10.0.0.9", label: "Camera 1", fresh: false }),
    resolve: () => ({
      protocol,
      left: 1,
      text: 0,
      right: 2,
      fresh,
      flags: [false, active, false, false],
      label: "Camera 1",
    }),
  } as unknown as TslReceiver;
  const host = vi.fn();
  const context = {
    runtimeDirectory,
    modules,
    ...(hostFeatures ? { hostFeatures } : {}),
    settings: {},
    publishFeedback: (value: ModuleFeedback) => values.push(value),
    requestHost: host,
  } as unknown as ModuleContext;
  return {
    instance: new MatrixFeedback(context, () => receiver),
    values,
    host,
    set: (state: { fresh?: boolean; active?: boolean; protocol?: string }) => {
      protocol = state.protocol ?? protocol;
      fresh = state.fresh ?? fresh;
      active = state.active ?? active;
    },
  };
}
describe("module-owned Matrix Tally feedback", () => {
  it("on a Hubble that hands it no feature list, says nothing about its lane, as before 1.10.0", async () => {
    for (const hostFeatures of [undefined, ["module-matrix-v1", "module-host-features-v1"]]) {
      const h = harness(undefined, undefined, hostFeatures);
      await h.instance.start();
      try {
        const lane: ModuleFeedbackSubscription = {
          id: "matrix",
          fields: { actionId: `column-${column}`, actionColumnId: column, settings, values: { enabled: false, actionType: "" } },
        };
        const row = request("tally-feedback");
        (row.fields as { actionId: string }).actionId = "row";
        h.instance.subscribe([lane, row]);
        h.set({ fresh: false });
        h.instance.emit();
        // The row goes unavailable with its label, as it always did, and nothing 1.10.0 added is sent.
        expect(h.values.at(-1)).toMatchObject({ state: "unavailable", appearance: { backgroundColor: null, glow: null } });
        expect(JSON.stringify(h.values)).not.toMatch(/"lane"|"stale"|notSent/);
        expect(h.values.filter((item) => item.fields?.actionId === `column-${column}`).at(-1)).toMatchObject({
          state: "unavailable",
          appearance: { backgroundColor: null, glow: null, cells: {} },
        });
      } finally {
        await h.instance.close();
      }
    }
  });
  it("says in its lane when a tally sender has gone, and dims the rows that were hearing it", async () => {
    const h = harness(undefined, undefined, ["module-matrix-summary-v1", "module-matrix-cell-states-v1"]);
    await h.instance.start();
    try {
      const lane: ModuleFeedbackSubscription = {
        id: "matrix",
        fields: { actionId: `column-${column}`, actionColumnId: column, settings, values: { enabled: false, actionType: "" } },
      };
      const row = request("tally-feedback");
      (row.fields as { actionId: string }).actionId = "row";
      const said = (actionId: string) => h.values.filter((item) => item.fields?.actionId === actionId).at(-1);
      h.instance.subscribe([lane, row]);
      // Tally is arriving: the lane has nothing to add and the row carries no mark.
      expect(said(`column-${column}`)).toMatchObject({ state: "unavailable", appearance: { lane: null } });
      expect(said("row")?.appearance?.cells?.tallyAddress).toEqual({ color: "#B91C1C", label: "1 · Camera 1" });
      h.set({ fresh: false });
      h.instance.emit();
      expect(said(`column-${column}`)?.appearance).toEqual({
        lane: { attention: "1 tally source lost", warning: "No tally from 10.0.0.9" },
      });
      expect(said("row")).toMatchObject({
        state: "unavailable",
        appearance: { cells: { tallyAddress: { color: null, label: "1 · Camera 1", stale: { reason: "No tally from 10.0.0.9" } } } },
      });
      // Nothing in this lane is ever "not sent": a tally row only shows what it hears.
      expect(JSON.stringify(h.values)).not.toContain("notSent");
      const before = h.values.length;
      h.instance.emit();
      expect(h.values, "nothing is said again while nothing changed").toHaveLength(before);
      h.set({ fresh: true });
      h.instance.emit();
      expect(said(`column-${column}`)?.appearance).toEqual({ lane: null });
      expect(said("row")?.appearance?.cells?.tallyAddress).toEqual({ color: "#B91C1C", label: "1 · Camera 1" });
    } finally {
      await h.instance.close();
    }
  });
  it("lights a plain row by Red tally and keeps explicit row colours, without host control calls", async () => {
    const h = harness();
    await h.instance.start();
    try {
      // From 1.7.0 a plain row names what is on, and Hubble lights each as the key's Feedback
      // column sets it. Red tally glows by the column's Glow on red tally.
      h.instance.subscribe([request("tally-feedback")]);
      expect(h.values.at(-1)).toMatchObject({
        state: "active",
        appearance: {
          backgroundColor: null,
          triggers: ["red"],
          glow: { color: "#D26B6B", cycleMs: 2000 },
        },
      });
      h.instance.subscribe([
        request("tally-feedback;feedback=on;colors=#13579B|#2468AC;glow=off"),
      ]);
      expect(h.values.at(-1)).toMatchObject({
        state: "active",
        appearance: { backgroundColor: "#13579B", glow: null },
      });
      h.set({ active: false });
      h.instance.emit();
      expect(h.values.at(-1)).toMatchObject({
        state: "inactive",
        appearance: { backgroundColor: "#2468AC", glow: null },
      });
      h.set({ fresh: false });
      h.instance.emit();
      expect(h.values.at(-1)).toMatchObject({
        state: "unavailable",
        appearance: { backgroundColor: null, glow: null },
      });
      expect(h.host).not.toHaveBeenCalled();
    } finally {
      await h.instance.close();
    }
  });
  // Dec 2, 2026: "it doesn't show up in feedbacks", then "we should have one for green tally and
  // red tally". A Tally Feedback row names Red tally and Green tally, a control row Following;
  // the key's Feedback column sets how each lights.
  it("names Red tally, Green tally and Following for Hubble to light", async () => {
    const h = harness();
    const row = (
      actionType: string,
      columnSettings: Record<string, unknown> = settings,
    ): ModuleFeedbackSubscription => {
      const base = request(actionType);
      return {
        ...base,
        fields: {
          ...base.fields,
          settings: columnSettings,
        } as ModuleFeedbackSubscription["fields"],
      };
    };
    await h.instance.start();
    try {
      // TSL 5.0: left lamp red, right lamp green.
      h.set({ protocol: "5.0" });
      h.instance.subscribe([row("tally-feedback", { ...settings, redFields: ["left", "right"] })]);
      expect(h.values.at(-1)).toMatchObject({
        state: "active",
        appearance: { triggers: ["red", "green"], backgroundColor: null },
      });
      expect(h.values.at(-1)?.appearance?.cells?.tallyAddress?.color).toBe("#B91C1C");
      // Only the green lamp read: Green tally alone, and the row is not on air.
      h.instance.subscribe([row("tally-feedback", { ...settings, redFields: ["right"] })]);
      expect(h.values.at(-1)).toMatchObject({
        state: "inactive",
        appearance: { triggers: ["green"], glow: null },
      });
      expect(h.values.at(-1)?.appearance?.cells?.tallyAddress?.color).toBe("#16A34A");
      // TSL 3.1: the Green tally flag is a column setting beside the Red tally flag.
      h.set({ protocol: "3.1" });
      h.instance.subscribe([row("tally-feedback", { ...settings, previewFlag: 2 })]);
      expect(h.values.at(-1)).toMatchObject({ appearance: { triggers: ["red", "green"] } });
      h.instance.subscribe([row("tally-feedback", { ...settings, previewFlag: 1 })]);
      expect(h.values.at(-1)).toMatchObject({ appearance: { triggers: ["red"] } });
      // The column's Glow on red tally off.
      h.instance.subscribe([row("tally-feedback", { ...settings, glow: false })]);
      expect(h.values.at(-1)).toMatchObject({ appearance: { triggers: ["red"], glow: null } });
      // A Button Tally key at its first position, Tally, lights Tally only.
      h.instance.subscribe([row("button-tally-follow")]);
      expect(h.values.at(-1)).toMatchObject({
        state: "active",
        appearance: { triggers: ["tally-only"], backgroundColor: null },
      });
      // The older follow control lights Following while it follows.
      h.instance.subscribe([row("follow-tally")]);
      expect(h.values.at(-1)).toMatchObject({
        state: "active",
        appearance: { triggers: ["following"], backgroundColor: null },
      });
      expect(h.host).not.toHaveBeenCalled();
    } finally {
      await h.instance.close();
    }
  });
  it("uses protocol-specific flags and selected red fields with independent row cycle overrides", async () => {
    const h = harness();
    const base = request(
      "tally-feedback;feedback=on;colors=#13579B|#2468AC;glow=on",
    );
    const configured = (
      redFields: string[],
      cycle: number,
      programFlag = 2,
    ) => ({
      ...base,
      fields: {
        ...base.fields,
        settings: { ...settings, redFields, programFlag, cycleMs: 1700 },
        values: { ...(base.fields.values as object), glowCycleMs: cycle },
      },
    });
    await h.instance.start();
    try {
      h.instance.subscribe([configured(["text"], 900)]);
      expect(h.values.at(-1)).toMatchObject({
        state: "active",
        appearance: { glow: { cycleMs: 900 } },
      });
      h.instance.subscribe([configured(["text"], 0, 1)]);
      expect(h.values.at(-1)).toMatchObject({
        state: "inactive",
        appearance: { glow: null },
      });
      h.set({ protocol: "5.0" });
      h.instance.subscribe([configured(["left", "right"], 0)]);
      expect(h.values.at(-1)).toMatchObject({
        state: "active",
        appearance: { glow: { cycleMs: 1700 } },
      });
      h.instance.subscribe([configured(["text"], 0)]);
      expect(h.values.at(-1)).toMatchObject({
        state: "inactive",
        appearance: { backgroundColor: "#2468AC", glow: null },
      });
      h.set({ fresh: false });
      h.instance.emit();
      expect(h.values.at(-1)).toMatchObject({
        state: "unavailable",
        appearance: { backgroundColor: null, glow: null },
      });
      expect(h.host).not.toHaveBeenCalled();
    } finally {
      await h.instance.close();
    }
  });
  it("keeps feedback disabled and ignores an observer button press", async () => {
    const h = harness(),
      value = request(
        "tally-feedback;feedback=off;colors=#13579B|#2468AC;glow=on",
      );
    await h.instance.start();
    try {
      h.instance.subscribe([value]);
      await h.instance.execute(value.fields);
      expect(h.values.at(-1)?.appearance).toMatchObject({
        backgroundColor: null,
        glow: null,
      });
      expect(h.host).not.toHaveBeenCalled();
    } finally {
      await h.instance.close();
    }
  });
  it("persists column following independently across module restarts", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "module-tally-"));
    const h = harness(directory);
    try {
      await h.instance.start();
      h.instance.subscribe([
        request("tally-feedback"),
        request("tally-feedback", otherColumn),
      ]);
      await h.instance.execute(request("button-tally-unfollow").fields);
      expect(
        [...h.values]
          .reverse()
          .find((value) => value.fields?.actionColumnId === column)?.state,
      ).toBe("inactive");
      expect(
        [...h.values]
          .reverse()
          .find((value) => value.fields?.actionColumnId === otherColumn)?.state,
      ).toBe("active");
      await h.instance.close();
      const restored = harness(directory);
      try {
        await restored.instance.start();
        restored.instance.subscribe([
          request("tally-feedback"),
          request("tally-feedback", otherColumn),
        ]);
        expect(
          [...restored.values]
            .reverse()
            .find((value) => value.fields?.actionColumnId === column)?.state,
        ).toBe("inactive");
        expect(
          [...restored.values]
            .reverse()
            .find((value) => value.fields?.actionColumnId === otherColumn)
            ?.state,
        ).toBe("active");
      } finally {
        await restored.instance.close();
      }
    } finally {
      await h.instance.close();
      await rm(directory, { recursive: true, force: true });
    }
  });
});

it("uses approved peers for switch controls and reports unavailable feedback after data access fails", async () => {
  const target = {
    kind: "connection" as const,
    connectionId: randomUUID(),
    moduleId: "hubble-tally-switch",
  };
  let allowed = true,
    readable = true,
    following = true;
  const execute = vi.fn(async (_target, _id, fields) => {
    following =
      fields.mode === "toggle" ? !following : fields.mode === "follow";
    return { status: "success", evidence: { kind: "local", summary: "Saved" } };
  });
  const modules = {
    bindings: async () => (allowed ? [{ target, allowActions: true }] : []),
    query: async () => {
      if (!readable) throw new Error("Read permission revoked");
      return { following };
    },
    subscribe: async () => async () => {},
    execute,
  } as unknown as NonNullable<ModuleContext["modules"]>;
  const h = harness(undefined, modules);
  try {
    await h.instance.start();
    h.instance.subscribe([request("tally-switch-follow")]);
    await vi.waitFor(() => expect(h.values.at(-1)?.state).toBe("active"));
    await h.instance.execute(request("tally-switch-unfollow").fields);
    expect(execute).toHaveBeenCalledWith(
      target,
      "follow",
      { mode: "unfollow" },
      undefined,
    );
    expect(h.values.at(-1)?.state).toBe("inactive");
    readable = false;
    await h.instance.execute(request("tally-switch-follow").fields);
    expect(h.values.at(-1)?.state).toBe("unavailable");
    allowed = false;
    await expect(
      h.instance.execute(request("tally-switch-toggle").fields),
    ).rejects.toThrow("Add a TALLY Switch module");
    expect(execute).toHaveBeenCalledTimes(2);
  } finally {
    await h.instance.close();
  }
});

it("routes legacy cross-column indication only to an approved owning receiver", async () => {
  const target = {
    kind: "connection" as const,
    connectionId: randomUUID(),
    moduleId: "hubble-tsl",
  };
  const execute = vi.fn(async () => ({
    status: "success",
    evidence: { kind: "local", summary: "Saved" },
  }));
  const modules = {
    bindings: async () => [{ target, allowActions: true }],
    query: async () => [otherColumn],
    execute,
  } as unknown as NonNullable<ModuleContext["modules"]>;
  const h = harness(undefined, modules);
  try {
    await h.instance.start();
    h.instance.subscribe([request("tally-feedback")]);
    await h.instance.execute({
      ...request("set-indication").fields,
      values: {
        actionType: "set-indication",
        targetColumnId: otherColumn,
        indication: false,
      },
    });
    expect(execute).toHaveBeenCalledWith(
      target,
      "set-column-indication",
      { columnId: otherColumn, enabled: false },
      undefined,
    );
  } finally {
    await h.instance.close();
  }
});

it("retains previous indication when saving the follow state fails", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "matrix-failure-"));
  const h = harness(path.join(directory, "blocked"));
  try {
    await h.instance.start();
    h.instance.subscribe([request("tally-feedback")]);
    await writeFile(path.join(directory, "blocked"), "not a directory");
    await expect(
      h.instance.execute(request("button-tally-unfollow").fields),
    ).rejects.toThrow();
    h.instance.emit();
    expect(h.values.at(-1)?.state).toBe("active");
  } finally {
    await h.instance.close();
    await rm(directory, { recursive: true, force: true });
  }
});
