import type { HubbleModule } from "@hubble/module-sdk";
import { Capture } from "./capture.js";

/** The commands each declared controls section may send. */
const SECTION_COMMANDS: Record<string, readonly string[] | undefined> = {
  captureControls: ["start", "stop", "marker"],
  transcriptControls: ["copy", "export", "clear", "restore"],
};

const module: HubbleModule = {
  createInstance(context) {
    const capture = new Capture(context);
    return {
      async start() {
        capture.start();
      },
      async execute() {
        return {
          status: "failure",
          category: "invalid-config",
          message: "MQTT Capture is available only from its sidebar page",
        };
      },
      async call(method, value, execution) {
        if (execution.signal.aborted) throw new Error("Page command cancelled");
        if (
          method !== "page.capture" ||
          !value ||
          typeof value !== "object" ||
          Array.isArray(value)
        )
          throw new Error("Unknown page command");
        const request = value as {
          sectionId?: string;
          commandId?: string;
          fields?: Record<string, unknown>;
          cursor?: unknown;
        };
        const commands = SECTION_COMMANDS[request.sectionId ?? ""];
        if (!commands) throw new Error("Unknown page control");
        if (!commands.includes(request.commandId ?? ""))
          throw new Error("Unknown page command");
        const fields = request.fields ?? {};
        switch (request.commandId) {
          case "start":
            return { ...capture.begin(fields.host, fields.port) };
          case "stop":
            return { ...capture.stop() };
          case "clear":
            return { ...capture.clear() };
          case "restore":
            return { ...capture.restore() };
          case "marker":
            return { ...capture.marker(fields.note) };
          case "copy":
          case "export":
            return { ...capture.text(request.cursor) };
          default:
            throw new Error("Unknown page command");
        }
      },
      async dispose() {
        capture.dispose();
      },
    };
  },
};
export default module;
