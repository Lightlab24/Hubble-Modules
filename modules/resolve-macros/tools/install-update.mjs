import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const id = "lightlab-resolve";
const version = "1.2.13";

export async function installUpdate(archive, request, expectedWorkspace) {
  const digest = createHash("sha256").update(archive).digest("hex");
  const stateFor = async (input) => {
    const response = await request(input);
    if (response.status !== "ok" || !response.state)
      throw new Error(
        response.message || "Hubble could not complete the module operation.",
      );
    return response.state;
  };
  const original = await stateFor({ operation: "list" });
  const workspaceId = original.workspaceId;
  function selection(state) {
    if (
      state.workspaceId !== workspaceId ||
      (expectedWorkspace && state.workspaceId !== expectedWorkspace)
    )
      throw new Error(
        "Switch Hubble back to the workspace you want to update and retry.",
      );
    const item = state.hostSelections?.find((item) => item.capabilityId === id);
    if (!item?.binding || !item.enabled || item.linkedPath)
      throw new Error(
        "Select a workspace with the installed Resolve module enabled, then retry.",
      );
    return item;
  }
  const previous = selection(original).binding;
  if (!/^1\.(0\.[0-3]|1\.0|2\.([0-9]|1[0-2]))$/.test(previous.package.version) && previous.package.version !== version)
    throw new Error(
      "This installer updates Resolve 1.0.0 through 1.2.12, or verifies an existing 1.2.13 installation.",
    );
  let state = original;
  const installed = (s) =>
    s.packages.find(
      (p) =>
        p.identity.moduleId === id &&
        p.identity.version === version &&
        p.identity.digest === digest,
    );
  if (!installed(state))
    state = await stateFor({
      operation: "import-archive",
      archive: archive.toString("base64"),
    });
  const update = installed(state);
  if (!update)
    throw new Error("The imported package does not match the Resolve update.");
  const binding = selection(state).binding;
  if (binding.package.digest !== digest) {
    if (binding.package.digest !== previous.package.digest)
      throw new Error(
        "The selected Resolve version changed during import. Review it in Hubble before retrying.",
      );
    state = await stateFor({
      operation: "host-select",
      workspaceId,
      capabilityId: id,
      identity: update.identity,
      pinned: binding.pinned,
      expectedDraftRevision: state.draftRevision,
    });
  }
  for (let attempt = 0; attempt < 20; attempt++) {
    if (selection(state).binding.package.digest !== digest)
      throw new Error("Hubble did not select the imported Resolve version.");
    const worker = state.running.find(
      (entry) =>
        entry.scope.kind === "host" &&
        entry.scope.workspaceId === workspaceId &&
        entry.scope.capabilityId === id &&
        entry.identity.digest === digest,
    );
    if (worker?.status === "running") return;
    if (worker?.status === "failed")
      throw new Error(worker.error || "The Resolve module failed to start.");
    await delay(300);
    state = await stateFor({ operation: "list" });
  }
  throw new Error(
    "Hubble selected the update and has not yet reported a running module. Rerun to check its status.",
  );
}

async function main() {
  const [clientPath, archivePath] = process.argv.slice(2);
  const { moduleRequest } = await import(
    pathToFileURL(resolve(clientPath)).href
  );
  const prefs = join(
    homedir(),
    "Library/Application Support/Hubble/service-settings.json",
  );
  let port = 42838;
  try {
    const settings = JSON.parse(await readFile(prefs, "utf8"));
    if (Number.isInteger(settings.browserPort)) port = settings.browserPort;
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  const options = {
    url: "http://127.0.0.1:" + port,
    passwordFile: process.env.HUBBLE_PASSWORD_FILE,
  };
  await installUpdate(
    await readFile(archivePath),
    (input) => moduleRequest(input, options),
    process.env.HUBBLE_WORKSPACE_ID,
  );
  console.log(
    "Resolve " +
      version +
      " is installed and running in the active Hubble workspace.",
  );
}

// Run only when this file itself is the command. A test runner bundles this code into its own
// entry file, where comparing import.meta.url with the command would also be true.
if (process.argv[1] && /(^|[\\/])install-update\.mjs$/.test(process.argv[1]) && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  main().catch((e) => {
    console.error(
      "Resolve update could not finish. " +
        e.message +
        (e.cause?.code ? " (" + e.cause.code + ")" : ""),
    );
    process.exitCode = 1;
  });
