import type { HubbleModule } from "@hubble/module-sdk";
import {
  addDevice,
  emptyList,
  removeDevice,
  setPolling,
  type DeviceList,
} from "./devices.js";

export default {
  createInstance(context) {
    let list: DeviceList = emptyList();
    let disposed = false;
    // The page reads everything it draws from this published state.
    const publish = () =>
      context.publishState({
        phase: "ready",
        message: null,
        observedAt: new Date().toISOString(),
        values: {
          devices: list.devices.map((device) => ({ ...device })),
          polling: list.polling,
        },
      });
    return {
      start: publish,
      call(method, request, execution) {
        execution.signal.throwIfAborted();
        if (disposed) throw new Error("Instance disposed");
        if (
          method !== "page.devices" ||
          !request ||
          typeof request !== "object" ||
          Array.isArray(request)
        )
          throw new Error("Unknown page command");
        const { commandId, value } = request as {
          commandId?: unknown;
          value?: unknown;
        };
        if (commandId === "add") list = addDevice(list);
        else if (commandId === "remove") list = removeDevice(list, value);
        else if (commandId === "set-polling") list = setPolling(list, value);
        else throw new Error("Unknown page command");
        publish();
        return { ok: true };
      },
      async execute() {
        throw new Error("No actions declared");
      },
      dispose() {
        disposed = true;
      },
    };
  },
} satisfies HubbleModule;
