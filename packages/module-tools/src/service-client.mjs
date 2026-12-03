#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";

// This source also ships bundled in the authoring kit; no checkout is needed there.

export async function moduleRequest(
  request,
  { url, passwordFile, timeoutMs = 30_000 } = {},
) {
  if (!url)
    throw new Error(
      "Choose an explicit Hubble service origin with --url; no app or product profile is selected by default",
    );
  let origin;
  try {
    origin = new URL(url);
  } catch {
    throw new Error(
      `"${url}" is not a web address. Give the Hubble service origin, such as http://127.0.0.1:42838`,
    );
  }
  if (!["http:", "https:"].includes(origin.protocol))
    throw new Error(
      `"${url}" must start with http:// or https://, such as http://127.0.0.1:42838`,
    );
  if (
    origin.username ||
    origin.password ||
    origin.pathname !== "/" ||
    origin.search ||
    origin.hash
  )
    throw new Error("Use a service origin without credentials or a path");
  const headers = { Origin: origin.origin };
  if (passwordFile) {
    const password = (await readFile(passwordFile, "utf8")).trimEnd();
    headers.Authorization = `Basic ${Buffer.from(`hubble:${password}`).toString("base64")}`;
  }
  let response;
  try {
    response = await fetch(new URL("/api/session", origin), {
      headers,
      signal: AbortSignal.timeout(timeoutMs),
      redirect: "error",
    });
  } catch (error) {
    const cause = error?.cause;
    const reason =
      cause?.code ??
      cause?.errors?.[0]?.code ??
      cause?.message ??
      (error?.name === "TimeoutError" ? "timed out" : "no answer");
    throw new Error(
      `Could not reach Hubble at ${origin.origin} (${reason}). Check that Hubble is running and that this is its address and port.`,
      { cause: error },
    );
  }
  if (response.status === 401)
    throw new Error(
      `Hubble at ${origin.origin} asks for a password. Put it in a file and pass --password-file <path>.`,
    );
  if (!response.ok)
    throw new Error(
      `Hubble at ${origin.origin} did not open a session (HTTP ${response.status}). Check that this address is Hubble's own page, not another service.`,
    );
  const session = await response.json();
  if (typeof session.token !== "string")
    throw new Error("Invalid service session");
  const socketUrl = new URL("/api/socket", origin);
  socketUrl.protocol = origin.protocol === "https:" ? "wss:" : "ws:";
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(
      socketUrl,
      ["hubble.v1", `hubble.session.${session.token}`],
      {
        headers,
        maxPayload: 40 * 1024 * 1024,
      },
    );
    const timer = setTimeout(
      () =>
        finish(
          new Error(
            "Module operation timed out; inspect current state before retrying",
          ),
        ),
      timeoutMs,
    );
    let done = false;
    function finish(error, value) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      socket.close();
      if (error) reject(error);
      else resolve(value);
    }
    socket.on("open", () =>
      socket.send(
        JSON.stringify({
          kind: "invoke",
          id: 0,
          channel: "hubble:desktop:connect",
          args: [],
        }),
      ),
    );
    socket.on("message", (data) => {
      try {
        const message = JSON.parse(data.toString());
        if (message.kind === "result" && message.id === 0) {
          if (!message.ok) {
            finish(new Error("Service subscription was rejected"));
            return;
          }
          socket.send(
            JSON.stringify({
              kind: "invoke",
              id: 1,
              channel: "hubble:desktop:modules",
              args: [request],
            }),
          );
          return;
        }
        if (message.kind === "result" && message.id === 1)
          finish(
            message.ok
              ? null
              : new Error(
                  `Hubble rejected the request${typeof message.error === "string" ? `: ${message.error}` : ""}. Run describe to see which operations this Hubble accepts.`,
                ),
            message.value,
          );
      } catch {
        finish(new Error("Invalid service response"));
      }
    });
    socket.on("error", () =>
      finish(
        new Error(
          `Could not open a connection to Hubble at ${origin.origin}. Check that Hubble is still running.`,
        ),
      ),
    );
    socket.on("close", () => {
      if (!done) finish(new Error("Service disconnected before the result"));
    });
  });
}
export function serviceHelp() {
  return [
    "Hubble service client",
    "",
    "Usage: node ./service-client.mjs --url <hubble-origin> [--password-file <path>] <operation>",
    "",
    "  describe                                   This Hubble's version, features and selected modules",
    "  list                                       The module library and what each connection runs",
    "  check-updates                              Ask the catalog for newer releases",
    "  inspect <project-folder-or-file>           Read a build without running it",
    "  import <project-folder-or-file>            Add a build to the library. Activates nothing",
    "  link <workspace> <connection> <folder>     Run a connection from a project folder",
    "  unlink <workspace> <connection>            Go back to the installed build",
    "  reload <workspace> <connection>            Load the linked folder's current build",
    "  logs <workspace> <connection>              What Hubble observed from the module",
    "  reload-all <workspace>                     Reload every enabled module in a workspace",
    "  cleanup                                    Remove builds nothing uses",
    "  host-link | host-unlink | host-reload | host-logs | host-open-folder <workspace> <capability> [folder]",
    "                                             The same, for a workspace module",
    "  request <file.json>                        Send any operation, such as select or rollback",
    "",
    "The usual origin on the computer that runs Hubble is http://127.0.0.1:42838.",
    "Workspace and connection IDs are in the describe and list results.",
  ].join("\n");
}
export async function runServiceTool(args) {
  if (args.length === 0 || args.some((item) => ["help", "--help", "-h"].includes(item)))
    return { status: "help", text: serviceHelp() };
  const options = {};
  const values = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--url" || args[i] === "--password-file") {
      const value = args[++i];
      if (value === undefined || value.startsWith("--"))
        throw new Error(`${args[i - 1]} needs a value after it.`);
      if (args[i - 1] === "--url") options.url = value;
      else options.passwordFile = value;
      continue;
    }
    values.push(args[i]);
  }
  const [operation, ...rest] = values;
  let request;
  if (operation === "request" && rest.length === 1)
    request = JSON.parse(await readFile(rest[0], "utf8"));
  else if (
    ["describe", "list", "check-updates", "cleanup"].includes(operation) &&
    !rest.length
  )
    request = { operation };
  else if (["inspect", "import"].includes(operation) && rest.length === 1)
    request = { operation, path: rest[0] };
  else if (
    ["reload", "logs", "unlink"].includes(operation) &&
    rest.length === 2
  )
    request = { operation, workspaceId: rest[0], connectionId: rest[1] };
  else if (
    ["host-reload", "host-logs", "host-unlink", "host-open-folder"].includes(
      operation,
    ) &&
    rest.length === 2
  )
    request = { operation, workspaceId: rest[0], capabilityId: rest[1] };
  else if (operation === "host-link" && rest.length === 3)
    request = {
      operation,
      workspaceId: rest[0],
      capabilityId: rest[1],
      path: rest[2],
    };
  else if (operation === "reload-all" && rest.length === 1)
    request = { operation, workspaceId: rest[0] };
  else if (operation === "link" && rest.length === 3)
    request = {
      operation,
      workspaceId: rest[0],
      connectionId: rest[1],
      path: rest[2],
    };
  else throw new Error(serviceHelp());
  return moduleRequest(request, options);
}
/** Whether this file is the program being run, through any symlink or Node option. */
function invokedDirectly() {
  if (!process.argv[1]) return false;
  try {
    return (
      realpathSync(process.argv[1]) ===
      realpathSync(fileURLToPath(import.meta.url))
    );
  } catch {
    return false;
  }
}
if (invokedDirectly()) {
  const plain = process.stderr.isTTY === true;
  runServiceTool(process.argv.slice(2)).then(
    (result) => {
      if (result?.status === "help") {
        console.log(result.text);
        return;
      }
      console.log(JSON.stringify(result ?? null, null, 2));
      if (result?.status === "error") process.exitCode = 1;
    },
    (error) => {
      console.error(
        plain
          ? error.message
          : JSON.stringify({ status: "error", message: error.message }),
      );
      process.exitCode = 1;
    },
  );
}
