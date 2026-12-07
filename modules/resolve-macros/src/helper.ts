import { serveModuleHelper } from "@hubble/module-sdk/helper-runtime";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { ModuleFrontendValue } from "@hubble/module-sdk/frontend";

const python =
  "/Applications/DaVinci Resolve/DaVinci Resolve.app/Contents/Resources/ResolvePython/ResolvePython";
const bridge = fileURLToPath(new URL("./bridge.py", import.meta.url));
function invoke(
  method: string,
  value: unknown,
  signal: AbortSignal,
): Promise<ModuleFrontendValue> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const process = execFile(
      python,
      ["-I", "-B", bridge, method],
      {
        signal,
        timeout:
          method === "run" || method === "resume"
            ? 101000
            : method === "discover"
              ? 20000
              : 6000,
        maxBuffer: 256 * 1024,
        killSignal: "SIGKILL",
        encoding: "utf8",
      },
      (error, stdout) => {
        if (error) {
          if ((error as NodeJS.ErrnoException).code === "ENOENT")
            return reject(
              new Error(
                "Resolve’s bundled Python is missing. Install Resolve 21.1 or later in Applications.",
              ),
            );
          return reject(
            new Error(
              signal.aborted || error.killed
                ? "Resolve was interrupted. Inspect its current state and the last run before pressing the button again."
                : "Resolve’s scripting process exited without completing the request.",
            ),
          );
        }
        try {
          const line = stdout
            .split("\n")
            .reverse()
            .find((s) => s.startsWith("RESOLVE_REPLY "));
          if (!line) throw new Error("Resolve returned no scripting result.");
          const reply = JSON.parse(line.slice(14));
          if (reply.error) throw new Error(String(reply.error));
          resolve(reply.value);
        } catch (e) {
          reject(e);
        }
      },
    );
    process.stdin?.on("error", () => {
      /* Process completion reports a failed launch. */
    });
    process.stdin?.end(JSON.stringify(value));
  });
}
serveModuleHelper({
  methods: Object.fromEntries(
    ["discover", "status", "run", "resume", "cancel", "clipLayers", "nodeStates", "selectClipLayer"].map((method) => [
      method,
      (value: unknown, signal: AbortSignal) => invoke(method, value, signal),
    ]),
  ),
});
