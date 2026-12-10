import { mkdtemp, readFile, rm } from "node:fs/promises";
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

const column = randomUUID();
const settings = {
  indicationEnabled: true,
  programFlag: 2,
  previewFlag: 1,
  redFields: ["text"],
  cycleMs: 2000,
  glow: true,
};
/** A camera key's Tally Feedback cell, by its TSL address, or the Button Tally key. */
function cell(actionId: string, actionType: string, address = 0): ModuleFeedbackSubscription {
  return {
    id: "matrix",
    fields: {
      actionId,
      actionColumnId: column,
      settings,
      values: { enabled: true, actionType, tallyAddress: address, tallyScreen: 0, glowCycleMs: 0 },
    },
  };
}
const control = (mode: string) => ({
  actionColumnId: column,
  actionId: "control",
  settings,
  values: { actionType: `button-tally-${mode}` },
});
const cameras = [cell("cam-1", "tally-feedback", 1), cell("cam-2", "tally-feedback", 2), cell("cam-3", "tally-feedback", 3)];

function harness(runtimeDirectory?: string, received = true) {
  const onAir = new Set<number>();
  let listening = true;
  const receiver = {
    health: () => ({ phase: listening ? "listening" : "error", error: null }),
    lost: () => undefined,
    resolve: (_screen: number, address: number) => ({
      protocol: "3.1",
      fresh: received,
      flags: [false, onAir.has(address), false, false],
      label: `Camera ${address}`,
    }),
  } as unknown as TslReceiver;
  const values: ModuleFeedback[] = [];
  const pressed: string[] = [];
  const logs: string[] = [];
  let refuse: string | null = null;
  const context = {
    runtimeDirectory,
    settings: {},
    publishFeedback: (value: ModuleFeedback) => values.push(value),
    log: (trace: { message: string }) => logs.push(trace.message),
    services: {
      request: vi.fn((service: string, _version: number, input: { actionId: string }) => {
        expect(service).toBe("buttons");
        if (refuse) return Promise.resolve({ pressed: false, message: refuse });
        pressed.push(input.actionId);
        return Promise.resolve({ pressed: true, message: null });
      }),
    },
  } as unknown as ModuleContext;
  const instance = new MatrixFeedback(context, () => receiver);
  return {
    instance,
    pressed,
    logs,
    /** What the Button Tally key shows now. */
    key: () =>
      values.filter((value) => value.fields?.actionId === "control").at(-1)?.appearance?.triggers,
    /** The switcher puts these cameras on air, and the receiver reports it. */
    air: async (...addresses: number[]) => {
      received = true;
      onAir.clear();
      for (const address of addresses) onAir.add(address);
      instance.tallyChanged();
      await Promise.resolve();
    },
    setListening: (value: boolean) => {
      listening = value;
    },
    refuse: (message: string | null) => {
      refuse = message;
    },
  };
}

describe("Button Tally", () => {
  it("steps Off, Tally and Tally + Button, and only Tally + Button presses keys", async () => {
    const h = harness();
    await h.instance.start();
    try {
      h.instance.subscribe([...cameras, cell("control", "button-tally-toggle")]);
      // Tally is where a column starts: keys light, nothing is pressed.
      expect(h.key()).toEqual(["tally-only"]);
      await h.air(1);
      expect(h.pressed).toEqual([]);
      // Toggle: Tally + Button. Camera 1 is on air now, so its key is pressed at once.
      await h.instance.execute(control("toggle"));
      expect(h.key()).toEqual(["following"]);
      expect(h.pressed).toEqual(["cam-1"]);
      // Toggle: Off. The camera keys go dark too.
      await h.instance.execute(control("toggle"));
      expect(h.key()).toEqual([]);
      await h.air(2);
      expect(h.pressed).toEqual(["cam-1"]);
      // Toggle: back to Tally.
      await h.instance.execute(control("toggle"));
      expect(h.key()).toEqual(["tally-only"]);
      // The set positions, by their saved IDs.
      await h.instance.execute(control("follow"));
      expect(h.key()).toEqual(["following"]);
      expect(h.pressed).toEqual(["cam-1", "cam-2"]);
      await h.instance.execute(control("tally"));
      expect(h.key()).toEqual(["tally-only"]);
      await h.instance.execute(control("unfollow"));
      expect(h.key()).toEqual([]);
    } finally {
      await h.instance.close();
    }
  });

  it("has two toggles that pivot on Tally + Button, to Tally or to Off", async () => {
    const h = harness();
    await h.instance.start();
    try {
      h.instance.subscribe([...cameras, cell("control", "button-tally-tally-press")]);
      await h.air(1);
      // Tally ⇄ Tally + Button, starting at Tally: on, catching up to camera 1.
      await h.instance.execute(control("tally-press"));
      expect(h.key()).toEqual(["following"]);
      expect(h.pressed).toEqual(["cam-1"]);
      await h.instance.execute(control("tally-press"));
      expect(h.key()).toEqual(["tally-only"]);
      // From Off it goes to Tally + Button too, never to Tally.
      await h.instance.execute(control("unfollow"));
      await h.air(2);
      await h.instance.execute(control("tally-press"));
      expect(h.key()).toEqual(["following"]);
      expect(h.pressed).toEqual(["cam-1", "cam-2"]);

      // Off ⇄ Tally + Button: from Tally + Button to Off, then back.
      await h.instance.execute(control("off-press"));
      expect(h.key()).toEqual([]);
      await h.air(3);
      expect(h.pressed).toEqual(["cam-1", "cam-2"]);
      await h.instance.execute(control("off-press"));
      expect(h.key()).toEqual(["following"]);
      expect(h.pressed).toEqual(["cam-1", "cam-2", "cam-3"]);
      // From Tally it goes to Tally + Button, never to Off.
      await h.instance.execute(control("tally"));
      await h.instance.execute(control("off-press"));
      expect(h.key()).toEqual(["following"]);
      // Turning on again catches up to the camera on air, as every way of turning it on does.
      expect(h.pressed).toEqual(["cam-1", "cam-2", "cam-3", "cam-3"]);
    } finally {
      await h.instance.close();
    }
  });

  it("is one Button Tally choice whose checklist the old choices open as", async () => {
    const { matrix } = await import("../src/matrix.js");
    const { decodeModuleChoice } = await import("@hubble/module-sdk");
    const editor = matrix.fields.find((field) => field.id === "actionType")!.choiceEditor!;
    expect(
      editor.choices
        .filter((choice) => choice.value.startsWith("button-tally") && !choice.hidden)
        .map((choice) => choice.value),
    ).toEqual(["button-tally"]);
    expect(decodeModuleChoice(editor, "button-tally")?.parameters.steps).toEqual(["press", "tally"]);
    for (const [saved, steps] of [
      ["button-tally-toggle", ["off", "tally", "press"]],
      ["button-tally-tally-press", ["press", "tally"]],
      ["button-tally-off-press", ["press", "off"]],
      ["button-tally-tally", ["tally"]],
      ["button-tally-follow", ["press"]],
      ["button-tally-unfollow", ["off"]],
      ["button-tally-follow-glow", ["press"]],
    ] as const)
      expect(decodeModuleChoice(editor, saved), saved).toMatchObject({
        value: "button-tally",
        parameters: { steps },
      });
  });

  it("steps through the ticked positions in the key's order", async () => {
    const h = harness();
    await h.instance.start();
    try {
      const key = (steps: string) => ({
        actionColumnId: column,
        actionId: "control",
        settings,
        values: { actionType: `button-tally;steps=${steps}` },
      });
      h.instance.subscribe([...cameras, cell("control", "button-tally;steps=off|press|tally")]);
      await h.air(2);
      // Starting at Tally: next is Off, then Tally + Button (catching up), then Tally.
      await h.instance.execute(key("off|press|tally"));
      expect(h.key()).toEqual([]);
      await h.instance.execute(key("off|press|tally"));
      expect(h.key()).toEqual(["following"]);
      expect(h.pressed).toEqual(["cam-2"]);
      await h.instance.execute(key("off|press|tally"));
      expect(h.key()).toEqual(["tally-only"]);
      // A position that isn't ticked goes to the first: at Tally, "press|off" goes to Tally + Button.
      await h.instance.execute(key("press|off"));
      expect(h.key()).toEqual(["following"]);
      // One ticked: every press sets it.
      await h.instance.execute(key("off"));
      await h.instance.execute(key("off"));
      expect(h.key()).toEqual([]);
    } finally {
      await h.instance.close();
    }
  });

  it("presses the camera that has just gone on air, once, and holds with two on air", async () => {
    const h = harness();
    await h.instance.start();
    try {
      h.instance.subscribe([...cameras, cell("control", "button-tally-follow")]);
      await h.instance.execute(control("follow"));
      expect(h.pressed).toEqual([]);
      await h.air(2);
      expect(h.pressed).toEqual(["cam-2"]);
      // The receiver says the same again: no second press.
      await h.air(2);
      expect(h.pressed).toEqual(["cam-2"]);
      // A mix: two on air holds, and coming back to the same camera presses nothing.
      await h.air(2, 3);
      await h.air(2);
      expect(h.pressed).toEqual(["cam-2"]);
      // Through a mix to another camera.
      await h.air(2, 3);
      await h.air(3);
      expect(h.pressed).toEqual(["cam-2", "cam-3"]);
      // Off air and back on is a fresh change, even for the same camera.
      await h.air();
      await h.air(3);
      expect(h.pressed).toEqual(["cam-2", "cam-3", "cam-3"]);
    } finally {
      await h.instance.close();
    }
  });

  it("never presses for the tally it finds after a reconnect or a workbook edit", async () => {
    const h = harness();
    await h.instance.start();
    try {
      h.instance.subscribe([...cameras, cell("control", "button-tally-follow")]);
      await h.instance.execute(control("follow"));
      await h.air(1);
      expect(h.pressed).toEqual(["cam-1"]);
      // The receiver drops out, and comes back with camera 2 on air: where it starts from.
      h.setListening(false);
      await h.air(1);
      h.setListening(true);
      await h.air(2);
      expect(h.pressed).toEqual(["cam-1"]);
      await h.air(3);
      expect(h.pressed).toEqual(["cam-1", "cam-3"]);
      // An edited workbook starts again from camera 3, without pressing.
      h.instance.subscribe([...cameras, cell("control", "button-tally-follow")]);
      expect(h.pressed).toEqual(["cam-1", "cam-3"]);
      await h.air(1);
      expect(h.pressed).toEqual(["cam-1", "cam-3", "cam-1"]);
    } finally {
      await h.instance.close();
    }
  });

  it("presses nothing for a camera on two keys, says so once, and reports a refused press", async () => {
    const h = harness();
    await h.instance.start();
    try {
      h.instance.subscribe([
        ...cameras,
        cell("cam-1-again", "tally-feedback", 1),
        cell("control", "button-tally-follow"),
      ]);
      await h.instance.execute(control("follow"));
      await h.air(1);
      await h.air(1);
      expect(h.pressed).toEqual([]);
      expect(h.logs.filter((line) => line.includes("more than one key"))).toHaveLength(1);
      h.refuse("That cell is not on a published, enabled button");
      await h.air(2);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(h.logs.at(-1)).toContain("That cell is not on a published, enabled button");
    } finally {
      await h.instance.close();
    }
  });

  it("keeps the position on this computer across a restart, and turning tally off stops presses", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "tsl-button-tally-"));
    try {
      const first = harness(directory);
      await first.instance.start();
      first.instance.subscribe([...cameras, cell("control", "button-tally-follow")]);
      await first.instance.execute(control("follow"));
      await first.instance.close();
      const saved = JSON.parse(await readFile(path.join(directory, "matrix-following.json"), "utf8"));
      expect(saved.pressing).toEqual({ [column]: true });

      // Started again, before any tally has arrived.
      const second = harness(directory, false);
      await second.instance.start();
      second.instance.subscribe([...cameras, cell("control", "button-tally-follow")]);
      expect(second.key()).toEqual(["following"]);
      // After a restart the first tally seen is where it starts from.
      await second.air(1);
      expect(second.pressed).toEqual([]);
      await second.air(2);
      expect(second.pressed).toEqual(["cam-2"]);
      // The column's own indication switch turned off turns presses off with it.
      await second.instance.execute({
        actionColumnId: column,
        actionId: "indication",
        settings,
        values: { actionType: "set-indication", targetColumnId: column, indication: false },
      });
      await second.instance.execute({
        actionColumnId: column,
        actionId: "indication",
        settings,
        values: { actionType: "set-indication", targetColumnId: column, indication: true },
      });
      expect(second.key()).toEqual(["tally-only"]);
      await second.air(3);
      expect(second.pressed).toEqual(["cam-2"]);
      await second.instance.close();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
