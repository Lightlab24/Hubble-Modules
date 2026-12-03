// Loading a project into a running Hubble, and updating it there. Everything goes through
// the kit's service client, so it can do only what that Hubble offers a local client.
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { compareModuleVersions, moduleFieldDefault } from "@hubble/module-sdk";
import { buildProject } from "./build-project.mjs";
import { projectMetadata, readModuleProject } from "./projects.mjs";

const client = path.join(import.meta.dirname, "service-client.mjs");

/** Sends one module operation to the Hubble at `url` and returns its answer. */
export async function hubbleRequest(url, request) {
  if (!url)
    throw new Error(
      "Say which Hubble to use with --url, such as --url http://127.0.0.1:42838. The kit never picks one by itself.",
    );
  const directory = await mkdtemp(path.join(tmpdir(), "hubble-request-"));
  try {
    const file = path.join(directory, "request.json");
    await writeFile(file, JSON.stringify(request));
    // Not a blocking call: the connector keeps answering its client while Hubble works.
    const result = await new Promise((resolve) =>
      execFile(
        process.execPath,
        [client, "--url", url, "request", file],
        { encoding: "utf8", timeout: 90_000, maxBuffer: 64 * 1024 * 1024 },
        (error, stdout, stderr) => resolve({ error, stdout, stderr }),
      ),
    );
    let answer = null;
    try {
      answer = JSON.parse(result.stdout || result.stderr);
    } catch {
      /* reported below */
    }
    if (!answer)
      throw new Error(
        result.error?.killed
          ? `Hubble at ${url} did not answer "${request.operation}" within 90 seconds.`
          : `Hubble at ${url} gave no usable answer to "${request.operation}".`,
      );
    if (answer.status === "error")
      throw new Error(answer.message ?? `Hubble refused "${request.operation}".`);
    return answer;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

const sameScope = (running, selection) =>
  "connectionId" in selection
    ? running.scope?.kind === "connection" &&
      running.scope.connectionId === selection.connectionId
    : running.scope?.kind === "host" &&
      running.scope.capabilityId === selection.capabilityId;

/** One line per module in the workspace this Hubble has open. */
function modulesIn(state) {
  const row = (selection, where) => {
    const running = (state.running ?? []).find((item) =>
      sameScope(item, selection),
    );
    return {
      name: selection.name,
      moduleId: selection.binding?.package.moduleId ?? null,
      version: selection.binding?.package.version ?? null,
      where,
      enabled: selection.enabled,
      status: running?.status ?? (selection.enabled ? "not running" : "off"),
      linkedFolder: selection.linkedPath,
      error: selection.error,
      ...("connectionId" in selection
        ? { connectionId: selection.connectionId }
        : { capabilityId: selection.capabilityId }),
    };
  };
  return [
    ...(state.selections ?? [])
      .filter((item) => item.binding)
      .map((item) => row(item, "device connection")),
    ...(state.hostSelections ?? [])
      .filter((item) => item.binding)
      .map((item) => row(item, "workspace module")),
  ];
}

/** What the Hubble at `url` is, and which modules its open workspace runs. */
export async function hubbleStatus(url) {
  const { state } = await hubbleRequest(url, { operation: "describe" });
  return {
    status: "connected",
    url,
    product: state.product ?? "hubble",
    version: state.host?.version ?? null,
    apiVersions: state.host?.apiVersions ?? [],
    features: state.host?.features ?? [],
    workspaceId: state.workspaceId,
    modules: modulesIn(state),
  };
}

/** Why this Hubble cannot run the module, or null when it can. */
function incompatibility(manifest, host) {
  if (!host || !("minimumVersion" in manifest.host)) return null;
  if (!host.apiVersions.includes(manifest.apiVersion))
    return `This Hubble (${host.version}) does not run module API ${manifest.apiVersion}.`;
  const missing = (manifest.host.requiredFeatures ?? []).filter(
    (id) => !host.features.includes(id),
  );
  if (missing.length > 0)
    return `This Hubble (${host.version}) lacks ${missing.length === 1 ? "a feature" : "features"} the module requires: ${missing.join(", ")}. Update Hubble, or stop requiring ${missing.length === 1 ? "it" : "them"}.`;
  if (compareModuleVersions(host.version, manifest.host.minimumVersion) < 0)
    return `The module needs Hubble ${manifest.host.minimumVersion} or newer, and this is ${host.version}.`;
  return null;
}

async function report(url, manifest, how, detail) {
  const { state } = await hubbleRequest(url, { operation: "list" });
  const modules = modulesIn(state).filter(
    (item) => item.moduleId === manifest.id,
  );
  const failed = modules.find((item) => item.error);
  return {
    status: failed ? "loaded-with-error" : "loaded",
    how,
    moduleId: manifest.id,
    version: manifest.version,
    modules,
    hint: failed
      ? `${manifest.name ?? manifest.id} was loaded, and Hubble reports: ${failed.error}`
      : detail,
  };
}

/**
 * Builds a project and puts it to work in the running Hubble. The first time, it adds
 * the module where it can. After that, each run reloads the module from the project
 * folder, which is how a change reaches Hubble.
 */
export async function loadProject({ directory, url, build = true }) {
  if (!url)
    throw new Error(
      "Say which Hubble to load into with --url, such as --url http://127.0.0.1:42838. The kit never picks one by itself.",
    );
  if (build) await buildProject(directory);
  const { manifest } = await readModuleProject(directory);
  const { root } = await projectMetadata(directory);
  const name = manifest.name ?? manifest.id;
  const { state } = await hubbleRequest(url, { operation: "describe" });
  const refusal = incompatibility(manifest, state.host);
  if (refusal) throw new Error(refusal);
  const workspaceId = state.workspaceId;
  const uses = (item) => item.binding?.package.moduleId === manifest.id;
  const connections = (state.selections ?? []).filter(uses);
  const workspaceModule = (state.hostSelections ?? []).find(uses);

  // Already in the workspace: run it from this folder, so every later load is a reload.
  if (connections.length > 0 || workspaceModule) {
    for (const item of connections) {
      const scope = { workspaceId, connectionId: item.connectionId };
      if (item.linkedPath !== root)
        await hubbleRequest(url, { operation: "link", ...scope, path: root });
      await hubbleRequest(url, { operation: "reload", ...scope });
    }
    if (workspaceModule) {
      const scope = { workspaceId, capabilityId: workspaceModule.capabilityId };
      if (workspaceModule.linkedPath !== root)
        await hubbleRequest(url, { operation: "host-link", ...scope, path: root });
      await hubbleRequest(url, { operation: "host-reload", ...scope });
    }
    return report(
      url,
      manifest,
      "updated",
      `${name} ${manifest.version} is running in Hubble from this folder. Run load again after each change.`,
    );
  }

  // Not in the workspace yet: put the build in Hubble's list.
  await hubbleRequest(url, { operation: "import", path: root });
  const canAdd =
    manifest.instanceScope === "workspace" &&
    (state.operations ?? []).includes("set-host-binding");
  if (!canAdd)
    return {
      status: "imported",
      how: "needs-adding",
      moduleId: manifest.id,
      version: manifest.version,
      modules: [],
      hint:
        manifest.instanceScope === "workspace"
          ? `${name} ${manifest.version} is in Hubble's list. In HubDash choose Module Connections > Add module > ${name}, then run load again.`
          : `${name} ${manifest.version} is in Hubble's list. A device module needs its settings from a person once: in HubDash choose Module Connections > Add module > ${name}, fill in its settings and save. Then run load again, and every change after that loads by itself.`,
    };

  // A workspace module has no device settings to ask for, so it can be added here.
  const listed = (await hubbleRequest(url, { operation: "list" })).state;
  const built = listed.packages
    .filter(
      (item) =>
        item.identity.moduleId === manifest.id &&
        item.identity.version === manifest.version,
    )
    .sort((a, b) => b.installedAt.localeCompare(a.installedAt))[0];
  if (!built)
    throw new Error(
      `Hubble imported ${name} and then did not list it. Open Module Connections and add it by hand.`,
    );
  const scope = { workspaceId, capabilityId: manifest.id };
  await hubbleRequest(url, {
    operation: "set-host-binding",
    scope: { kind: "host", ...scope },
    binding: {
      package: built.identity,
      configVersion: manifest.configVersion,
      savedActionVersion: manifest.savedActionVersion ?? 1,
      pinned: false,
      ...(manifest.matrix ? { matrix: manifest.matrix } : {}),
      ...(manifest.actionUi === undefined ? {} : { actionUi: manifest.actionUi }),
      settings: Object.fromEntries(
        manifest.settings.map((field) => [field.id, moduleFieldDefault(field)]),
      ),
    },
    expectedDraftRevision: listed.draftRevision,
  });
  await hubbleRequest(url, { operation: "host-link", ...scope, path: root });
  return report(
    url,
    manifest,
    "added",
    `${name} ${manifest.version} was added to the open workspace and runs from this folder. Its page is in HubDash's sidebar. Run load again after each change.`,
  );
}

/** What Hubble observed from the module a project builds, newest last. */
export async function moduleLogs({ directory, url }) {
  const { manifest } = await readModuleProject(directory);
  const { state } = await hubbleRequest(url, { operation: "describe" });
  const uses = (item) => item.binding?.package.moduleId === manifest.id;
  const connection = (state.selections ?? []).find(uses);
  const workspaceModule = (state.hostSelections ?? []).find(uses);
  if (!connection && !workspaceModule)
    throw new Error(
      `${manifest.name ?? manifest.id} is not in the workspace this Hubble has open. Run load first.`,
    );
  const answer = await hubbleRequest(
    url,
    connection
      ? {
          operation: "logs",
          workspaceId: state.workspaceId,
          connectionId: connection.connectionId,
        }
      : {
          operation: "host-logs",
          workspaceId: state.workspaceId,
          capabilityId: workspaceModule.capabilityId,
        },
  );
  const records = (answer.diagnostics?.records ?? []).slice(-200);
  return {
    status: "logs",
    moduleId: manifest.id,
    records: records.map((item) => ({
      at: item.observedAt,
      level: item.level,
      version: item.identity?.version,
      stage: item.stage,
      message: item.message,
      ...(item.details ? { details: item.details } : {}),
    })),
  };
}
