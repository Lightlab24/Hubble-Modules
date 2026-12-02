// Loading a project into a running Hubble and updating it there, through the real
// service client against a stand-in for Hubble's module service.
import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { runModuleTool } from "../dist/module-tool.mjs";
import { createConnector } from "../dist/mcp-server.mjs";
import { startFakeHubble } from "./support/fake-hubble.mjs";

const examples = path.resolve(import.meta.dirname, "../../../examples");
const loadProject = ({ directory, url }) =>
  runModuleTool(["load", directory, ...(url ? ["--url", url] : [])]);
/** Calls one of the connector's tools the way an AI tool would, and returns its text. */
async function callTool(url, name, args) {
  const result = await createConnector({ url })("tools/call", {
    name,
    arguments: args,
  });
  assert.equal(result.isError, undefined, result.content[0].text);
  return result.content[0].text;
}

async function withProject(run) {
  const directory = await mkdtemp(path.join(tmpdir(), "hubble-load-test-"));
  try {
    return await run(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test("a workspace module is added by load, then every later load reloads it from its folder", () =>
  withProject(async (directory) => {
    const project = path.join(directory, "page");
    await cp(path.join(examples, "module-page"), project, {
      recursive: true,
      filter: (source) => !source.split(path.sep).includes("dist"),
    });
    const hubble = await startFakeHubble({
      version: "2.4.0",
      features: [
        "module-pages-v1",
        "module-custom-pages-v1",
        "module-custom-pages-full-page-v1",
        "module-workspace-instances-v1",
        "module-controls-v1",
      ],
    });
    try {
      const first = await loadProject({ directory: project, url: hubble.url });
      assert.equal(first.status, "loaded");
      assert.equal(first.how, "added");
      assert.deepEqual(hubble.operationsSeen(), [
        "describe",
        "import",
        "list",
        "set-host-binding",
        "host-link",
        "list",
      ]);
      const binding = hubble.calls.find(
        (item) => item.operation === "set-host-binding",
      );
      assert.equal(binding.scope.capabilityId, "example-module-page");
      assert.equal(binding.expectedDraftRevision, 7);
      assert.equal(binding.binding.pinned, false);
      assert.equal(first.modules[0].status, "running");
      assert.match(first.hint, /was added to the open workspace/u);

      // A change: the version goes up, and one more load carries it into Hubble.
      const pkgFile = path.join(project, "package.json");
      const pkg = JSON.parse(await readFile(pkgFile, "utf8"));
      await writeFile(pkgFile, JSON.stringify({ ...pkg, version: "0.2.0" }));
      hubble.calls.length = 0;
      const second = await loadProject({ directory: project, url: hubble.url });
      assert.equal(second.how, "updated");
      // Already linked to this folder, so it is a reload and nothing else.
      assert.deepEqual(hubble.operationsSeen(), ["describe", "host-reload", "list"]);
      assert.equal(second.modules[0].version, "0.2.0");
      assert.match(second.hint, /0\.2\.0 is running in Hubble from this folder/u);

      // The connector's tools read the same Hubble it was set up with.
      const status = JSON.parse(await callTool(hubble.url, "hubble_status", {}));
      assert.equal(status.version, "2.4.0");
      assert.equal(status.modules[0].where, "workspace module");
      assert.equal(status.modules[0].linkedFolder, await realpath(project));
      const logs = JSON.parse(
        await callTool(hubble.url, "module_logs", { folder: project }),
      );
      assert.equal(logs.records[0].message, "Module started");
      // And load_module is the same load, said in words the model can pass on.
      const viaTool = await callTool(hubble.url, "load_module", { folder: project });
      assert.match(viaTool, /^Module page example 0\.2\.0 is running in Hubble from this folder/u);
    } finally {
      await hubble.stop();
    }
  }));

test("a device module goes into Hubble's list for a person to add once, and is reloaded after that", () =>
  withProject(async (directory) => {
    const project = path.join(directory, "device");
    await runModuleTool(["create", project, "test-device"]);
    const hubble = await startFakeHubble();
    try {
      const first = await runModuleTool(["load", project, "--url", hubble.url]);
      assert.equal(first.status, "imported");
      assert.equal(first.how, "needs-adding");
      assert.match(
        first.hint,
        /Module Connections > Add module > Test Device, fill in its settings and save\. Then run load again/u,
      );
      assert.deepEqual(hubble.operationsSeen(), ["describe", "import"]);
      // The person adds it in HubDash.
      const connectionId = hubble.addConnection(hubble.state.packages[0].identity);
      hubble.calls.length = 0;
      const second = await runModuleTool(["load", project, "--url", hubble.url]);
      assert.equal(second.how, "updated");
      assert.deepEqual(hubble.operationsSeen(), ["describe", "link", "reload", "list"]);
      assert.equal(hubble.calls[1].connectionId, connectionId);
      assert.equal(second.modules[0].where, "device connection");
    } finally {
      await hubble.stop();
    }
  }));

test("load refuses a Hubble that cannot run the module, and one that was not named", () =>
  withProject(async (directory) => {
    const project = path.join(directory, "page");
    await cp(path.join(examples, "module-page"), project, {
      recursive: true,
      filter: (source) => !source.split(path.sep).includes("dist"),
    });
    const hubble = await startFakeHubble({
      version: "2.0.18",
      features: ["module-pages-v1", "module-custom-pages-v1"],
    });
    try {
      await assert.rejects(
        loadProject({ directory: project, url: hubble.url }),
        /This Hubble \(2\.0\.18\) lacks features the module requires: module-custom-pages-full-page-v1, module-workspace-instances-v1, module-controls-v1/u,
      );
      assert.deepEqual(hubble.operationsSeen(), ["describe"]);
      await assert.rejects(
        loadProject({ directory: project }),
        /Say which Hubble to load into with --url/u,
      );
      await assert.rejects(
        loadProject({ directory: project, url: "http://127.0.0.1:9" }),
        /Could not reach Hubble at http:\/\/127\.0\.0\.1:9/u,
      );
    } finally {
      await hubble.stop();
    }
  }));
