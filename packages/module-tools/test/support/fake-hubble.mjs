// A stand-in for a running Hubble's module service: the session and socket the kit's
// service client talks to, with just enough state to add, link and reload a module.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { WebSocketServer } from "ws";

export async function startFakeHubble({
  version = "2.4.0",
  features = [],
  operations = ["describe", "list", "import", "link", "reload", "logs", "set-host-binding", "host-link", "host-reload", "host-logs"],
} = {}) {
  const workspaceId = "11111111-1111-4111-8111-111111111111";
  const calls = [];
  let builds = 0;
  const state = {
    workspaceId,
    draftRevision: 7,
    product: "hubble",
    host: { version, apiVersions: [1], features },
    packages: [],
    running: [],
    selections: [],
    hostSelections: [],
    operations,
  };
  const install = async (folder, origin) => {
    const manifest = JSON.parse(
      await readFile(path.join(folder, "dist/hubble-module.json"), "utf8"),
    );
    const item = {
      identity: {
        moduleId: manifest.id,
        version: manifest.version,
        digest: String(++builds).padStart(64, "0"),
      },
      manifest,
      origin,
      installedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, builds)).toISOString(),
      directory: folder,
    };
    state.packages.push(item);
    return item;
  };
  const run = (scope, identity) => {
    state.running = state.running.filter(
      (item) => JSON.stringify(item.scope) !== JSON.stringify(scope),
    );
    state.running.push({ scope, identity, status: "running", generation: null, pid: null, state: null, feedback: [], error: null });
  };
  async function answer(request) {
    calls.push(request);
    const ok = (extra = {}) => ({ status: "ok", state, ...extra });
    switch (request.operation) {
      case "describe":
      case "list":
        return ok();
      case "import":
        await install(request.path, "local");
        return ok();
      case "set-host-binding": {
        if (request.expectedDraftRevision !== state.draftRevision)
          return { status: "error", message: "Workspace changed" };
        state.draftRevision++;
        state.hostSelections.push({
          workspaceId,
          capabilityId: request.scope.capabilityId,
          name: request.binding.package.moduleId,
          enabled: true,
          binding: request.binding,
          linkedPath: null,
          error: null,
          rollbackAvailable: false,
        });
        run({ kind: "host", workspaceId, capabilityId: request.scope.capabilityId }, request.binding.package);
        return ok();
      }
      case "host-link":
      case "link": {
        const selection =
          request.operation === "link"
            ? state.selections.find((item) => item.connectionId === request.connectionId)
            : state.hostSelections.find((item) => item.capabilityId === request.capabilityId);
        if (!selection) return { status: "error", message: "Unknown module" };
        selection.linkedPath = request.path;
        return ok();
      }
      case "host-reload":
      case "reload": {
        const host = request.operation === "host-reload";
        const selection = host
          ? state.hostSelections.find((item) => item.capabilityId === request.capabilityId)
          : state.selections.find((item) => item.connectionId === request.connectionId);
        if (!selection?.linkedPath) return { status: "error", message: "Nothing linked" };
        const built = await install(selection.linkedPath, "development");
        selection.binding = { ...selection.binding, package: built.identity };
        run(
          host
            ? { kind: "host", workspaceId, capabilityId: request.capabilityId }
            : { kind: "connection", workspaceId, connectionId: request.connectionId },
          built.identity,
        );
        return ok();
      }
      case "logs":
      case "host-logs":
        return ok({
          diagnostics: {
            records: [
              { observedAt: "2026-01-01T00:00:00.000Z", level: "info", identity: { version: "1.0.0" }, generation: "g", stage: "start", message: "Module started" },
            ],
          },
        });
      default:
        return { status: "error", message: `Unsupported operation: ${request.operation}` };
    }
  }
  const http = createServer((request, response) => {
    if (request.url === "/api/session") {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ token: "test-token" }));
    } else response.writeHead(404).end();
  });
  const sockets = new WebSocketServer({
    server: http,
    path: "/api/socket",
    handleProtocols: () => "hubble.v1",
  });
  sockets.on("connection", (socket) => {
    socket.on("message", (data) => {
      const message = JSON.parse(data.toString());
      if (message.channel === "hubble:desktop:connect")
        socket.send(JSON.stringify({ kind: "result", id: message.id, ok: true }));
      else
        void answer(message.args[0]).then((value) =>
          socket.send(JSON.stringify({ kind: "result", id: message.id, ok: true, value })),
        );
    });
  });
  await new Promise((resolve) => http.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${http.address().port}`,
    state,
    calls,
    operationsSeen: () => calls.map((item) => item.operation),
    /** A device module a person has already added, as Add module would leave it. */
    addConnection(identity) {
      const connectionId = "22222222-2222-4222-8222-222222222222";
      state.selections.push({ workspaceId, connectionId, name: "Device", enabled: true, binding: { package: identity }, linkedPath: null, error: null, rollbackAvailable: false });
      return connectionId;
    },
    async stop() {
      for (const socket of sockets.clients) socket.terminate();
      await new Promise((resolve) => http.close(resolve));
    },
  };
}
