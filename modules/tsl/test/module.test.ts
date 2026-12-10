import net from "node:net";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import module from "../src/module.js";
import { packet31 } from "./fixtures/tsl-packets.js";
import type {
  ModuleContext,
  ModuleState,
  ModuleFeedback,
} from "@hubble/module-sdk";
describe("module-owned TSL observations", () => {
  it("exposes real Ross TCP traffic through the page, feedback and public data, clearing it on disconnect", async () => {
    const server = net.createServer();
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const port = (server.address() as net.AddressInfo).port;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    const states: ModuleState[] = [],
      feedback: ModuleFeedback[] = [];
    const publish = vi.fn(async () => {});
    const context = {
      // A Hubble that has the lane features; the module does not require them.
      hostFeatures: ["module-matrix-summary-v1", "module-matrix-cell-states-v1"],
      scope: {
        kind: "connection",
        workspaceId: randomUUID(),
        connectionId: randomUUID(),
      },
      instanceId: randomUUID(),
      settings: {
        name: "Ross tally",
        protocol: "3.1",
        transport: "tcp",
        bindAddress: "127.0.0.1",
        port,
        sourceAddress: "",
        staleAfterMs: 0,
        feedbackMappings: [
          {
            id: "camera-1",
            values: {
              name: "Camera 1",
              screen: 0,
              address: 1,
              indicator: "default",
            },
          },
        ],
      },
      publishState: (state: ModuleState) => states.push(state),
      publishFeedback: (value: ModuleFeedback) => feedback.push(value),
      publishEvent: vi.fn(),
      log: vi.fn(),
      modules: { publish },
    } as unknown as ModuleContext;
    const instance = module.createInstance(context);
    let socket: net.Socket | undefined;
    try {
      await instance.start();
      socket = net.connect(port, "127.0.0.1");
      await once(socket, "connect");
      socket.write(packet31(1, 2, "CAM 1"));
      await vi.waitFor(() =>
        expect(feedback.at(-1)).toMatchObject({
          id: "tally",
          fields: { mappingId: "camera-1" },
          state: "active",
        }),
      );
      // The page reads live tally through its own command, not the published state.
      expect(states.at(-1)?.values).toMatchObject({ received: 1, invalidPackets: 0 });
      expect(states.at(-1)?.values.discovery).toBeUndefined();
      expect(
        await instance.call?.(
          "page.tsl",
          { sectionId: "app", commandId: "live", value: { after: 0 } },
          { signal: new AbortController().signal, log: vi.fn() },
        ),
      ).toMatchObject({
        full: true,
        rows: [{ key: "0:1", address: 1, label: "CAM 1", lamps: [0, 1, 0, 0], fresh: true, sender: "127.0.0.1" }],
        listener: { phase: "listening", error: null, invalidPackets: 0 },
      });
      expect(
        await instance.queryData?.(
          { id: "tally", version: 1, input: null },
          { signal: new AbortController().signal },
        ),
      ).toMatchObject({
        phase: "listening",
        displays: [[0, 1, 2, 0, 0, 0, true, 1]],
      });
      expect(publish).toHaveBeenCalledWith(
        "tally",
        1,
        expect.objectContaining({ phase: "listening" }),
      );
      // A Button Matrix lane with one Tally Feedback row on that address, and the column's own subscription.
      const column = randomUUID(),
        settings = { indicationEnabled: true, programFlag: 2, redFields: ["text"], cycleMs: 2000 };
      const said = (actionId: string) => feedback.filter((item) => item.fields?.actionId === actionId).at(-1);
      await instance.subscribeFeedback?.(
        [
          { id: "matrix", fields: { actionId: `column-${column}`, actionColumnId: column, settings, values: { enabled: false, actionType: "" } } },
          { id: "matrix", fields: { actionId: "row", actionColumnId: column, settings, values: { enabled: true, actionType: "tally-feedback", tallyAddress: 1, tallyScreen: 0, glowCycleMs: 0 } } },
        ],
        { signal: new AbortController().signal },
      );
      expect(said(`column-${column}`)?.appearance).toEqual({ lane: null });
      expect(said("row")?.appearance?.cells?.tallyAddress).toMatchObject({ label: "1 · CAM 1" });
      expect(said("row")?.appearance?.cells?.tallyAddress).not.toHaveProperty("stale");
      socket.end();
      await vi.waitFor(() =>
        expect(feedback.filter((item) => item.id === "tally").at(-1)?.state).toBe("unavailable"),
      );
      // The sender closed its connection: the lane says so, names it, and the row is dimmed.
      await vi.waitFor(() =>
        expect(said(`column-${column}`)?.appearance).toEqual({
          lane: { attention: "1 tally source lost", warning: "No tally from 127.0.0.1" },
        }),
      );
      expect(said("row")).toMatchObject({
        state: "unavailable",
        appearance: { cells: { tallyAddress: { label: "1 · CAM 1", stale: { reason: "No tally from 127.0.0.1" } } } },
      });
      // It connects again and tally arrives: no mark is left.
      socket = net.connect(port, "127.0.0.1");
      await once(socket, "connect");
      socket.write(packet31(1, 2, "CAM 1"));
      await vi.waitFor(() => expect(said(`column-${column}`)?.appearance).toEqual({ lane: null }));
      expect(said("row")?.appearance?.cells?.tallyAddress).not.toHaveProperty("stale");
    } finally {
      socket?.destroy();
      await instance.dispose();
    }
  });
});
