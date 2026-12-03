// The connector an AI coding tool starts, driven over its real protocol: one JSON message
// per line on standard input and output.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import readline from "node:readline";
import test from "node:test";
import { runModuleTool } from "../dist/module-tool.mjs";

const server = path.resolve(import.meta.dirname, "../dist/mcp-server.mjs");

function startConnector(args = []) {
  const child = spawn(process.execPath, [server, ...args], {
    stdio: ["pipe", "pipe", "pipe"],
  });
  const waiting = new Map();
  const stray = [];
  readline.createInterface({ input: child.stdout }).on("line", (line) => {
    // Anything on standard output that is not a protocol message breaks the client.
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      stray.push(line);
      return;
    }
    waiting.get(message.id)?.(message);
    waiting.delete(message.id);
  });
  let stderr = "";
  child.stderr.on("data", (chunk) => (stderr += chunk));
  let next = 0;
  const send = (message) => child.stdin.write(JSON.stringify(message) + "\n");
  return {
    stray,
    stderr: () => stderr,
    notify: (method) => send({ jsonrpc: "2.0", method }),
    request(method, params) {
      const id = ++next;
      const answer = new Promise((resolve) => waiting.set(id, resolve));
      send({ jsonrpc: "2.0", id, method, ...(params ? { params } : {}) });
      return answer;
    },
    async call(name, args = {}) {
      const { result } = await this.request("tools/call", { name, arguments: args });
      return result;
    },
    stop: () =>
      new Promise((resolve) => {
        child.once("exit", resolve);
        child.stdin.end();
      }),
  };
}

test("an AI tool can connect, read the rules, and build a module with nothing but the connector", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "hubble-connector-test-"));
  const connector = startConnector();
  try {
    const { result: hello } = await connector.request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "test", version: "0" },
    });
    assert.equal(hello.protocolVersion, "2025-06-18");
    assert.equal(hello.serverInfo.name, "hubble-modules");
    assert.deepEqual(Object.keys(hello.capabilities), ["tools"]);
    assert.match(hello.instructions, /Call read_guide first/u);
    connector.notify("notifications/initialized");
    assert.deepEqual((await connector.request("ping")).result, {});

    const { result: listed } = await connector.request("tools/list");
    assert.deepEqual(
      listed.tools.map((tool) => tool.name),
      [
        "read_guide",
        "create_module",
        "check_module",
        "hubble_status",
        "load_module",
        "module_logs",
        "prepare_submission",
        "kit_report",
      ],
    );
    for (const tool of listed.tools) {
      assert.equal(tool.inputSchema.type, "object", tool.name);
      assert.ok(tool.description.length > 40, tool.name);
    }
    // Only the tools that change nothing say so.
    assert.deepEqual(
      listed.tools.filter((tool) => tool.annotations.readOnlyHint).map((tool) => tool.name),
      ["read_guide", "hubble_status", "module_logs", "kit_report"],
    );

    // The rules: the index, one reference, and the list of examples.
    const index = await connector.call("read_guide");
    assert.match(index.content[0].text, /^---\nname: hubble-module-author/u);
    const layout = await connector.call("read_guide", { name: "page-layout" });
    assert.match(layout.content[0].text, /^# The module page layout/u);
    const examples = await connector.call("read_guide", { name: "examples" });
    assert.match(examples.content[0].text, /^- module-page: /mu);
    const missing = await connector.call("read_guide", { name: "no-such-guide" });
    assert.equal(missing.isError, true);
    assert.match(missing.content[0].text, /The guides are: .*page-layout/u);
    assert.equal((await connector.call("read_guide", { name: "../../x" })).isError, true);

    // Create and check, sent together: the connector runs them one after the other.
    const project = path.join(directory, "acme-switcher");
    const [created, checked] = await Promise.all([
      connector.call("create_module", { folder: project, moduleId: "acme-switcher" }),
      connector.call("check_module", { folder: project }),
    ]);
    assert.equal(created.isError, undefined, created.content[0].text);
    assert.equal(JSON.parse(created.content[0].text).moduleId, "acme-switcher");
    assert.equal(checked.isError, undefined, checked.content[0].text);
    const check = JSON.parse(checked.content[0].text);
    assert.deepEqual(
      { status: check.status, tests: check.tests, warnings: check.warnings, actions: check.actions },
      { status: "checked", tests: 1, warnings: [], actions: ["set-state"] },
    );

    // A mistake comes back as a result the model can read, never a protocol fault.
    await writeFile(path.join(project, "src/config.ts"), "export const settings: = ;\n");
    const broken = await connector.call("check_module", { folder: project });
    assert.equal(broken.isError, true);
    assert.match(broken.content[0].text, /src\/config\.ts:1:\d+: Unexpected/u);

    // No Hubble was named at setup, so the tools that need one ask for it.
    const status = await connector.call("hubble_status");
    assert.equal(status.isError, true);
    assert.match(status.content[0].text, /No Hubble address is set\. Ask the person/u);

    assert.equal((await connector.request("tools/call", { name: "nope" })).error.code, -32602);
    assert.equal((await connector.request("resources/list")).error.code, -32601);
    assert.deepEqual(connector.stray, [], "nothing but protocol messages on standard output");
  } finally {
    await connector.stop();
    await rm(directory, { recursive: true, force: true });
  }
  assert.equal(connector.stderr(), "");
});

test("submit checks and packs the module and fills in the GitHub form, without posting", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "hubble-submit-test-"));
  try {
    const project = path.join(directory, "acme-switcher");
    await runModuleTool(["create", project, "acme-switcher"]);
    const ready = await runModuleTool(["submit", project]);
    assert.equal(ready.status, "ready-to-submit");
    assert.equal(ready.opened, false);
    assert.equal(path.basename(ready.file), "acme-switcher-1.0.0.hubble-module");
    assert.equal(path.dirname(ready.file), path.join(await realDirectory(project), "submission"));
    const inspected = await runModuleTool(["inspect", ready.file]);
    assert.equal(inspected.digest, ready.digest);
    if (ready.zipped) assert.equal(ready.attach, `${ready.file}.zip`);
    const url = new URL(ready.url);
    assert.equal(url.origin + url.pathname, "https://github.com/Lightlab24/Hubble-Modules/issues/new");
    assert.equal(url.searchParams.get("template"), "module-submission.yml");
    assert.equal(url.searchParams.get("title"), "Module submission: Acme Switcher 1.0.0");
    assert.match(url.searchParams.get("capabilities"), /Actions \(1\): Set state/u);
    assert.match(url.searchParams.get("testing"), /build passed, 1 test passed, validate passed with 0 warnings/u);
    assert.match(url.searchParams.get("testing"), new RegExp(`Package digest: ${ready.digest}`, "u"));
    // No repository of its own, so no source is claimed for it.
    assert.equal(ready.source, null);
    assert.equal(url.searchParams.get("source"), null);
    assert.match(ready.hint, /drag in .+acme-switcher-1\.0\.0\.hubble-module/u);

    // The same build again is the same file. A changed module under the same version is refused.
    assert.equal((await runModuleTool(["submit", project])).digest, ready.digest);
    const actions = path.join(project, "src/actions.ts");
    await writeFile(
      actions,
      (await readFile(actions, "utf8")).replace('label: "Set state"', 'label: "Set the state"'),
    );
    await assert.rejects(
      runModuleTool(["submit", project]),
      /is an earlier build of version 1\.0\.0, and the module has changed since\. Raise "version"/u,
    );

    // A failing test stops it before anything is packed.
    const broken = path.join(directory, "broken");
    await runModuleTool(["create", broken, "broken-device"]);
    await writeFile(
      path.join(broken, "test/module.test.ts"),
      'import { test } from "node:test";\nimport assert from "node:assert/strict";\ntest("fails", () => { assert.equal(1, 2); });\n',
    );
    await assert.rejects(runModuleTool(["submit", broken]), /Tests failed/u);
    await assert.rejects(readFile(path.join(broken, "submission/broken-device-1.0.0.hubble-module")));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

async function realDirectory(directory) {
  const { realpath } = await import("node:fs/promises");
  return realpath(directory);
}

test("connect registers the connector with the named tool and gives it the skill", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "hubble-connect-test-"));
  try {
    // Stand-ins for the claude and codex commands, which record what they were asked.
    const bin = path.join(directory, "bin");
    const home = path.join(directory, "home");
    await mkdir(bin);
    await mkdir(home);
    for (const name of ["claude", "codex"])
      await writeFile(
        path.join(bin, name),
        `#!/bin/sh\nprintf '%s\\n' "$*" >> "${directory}/${name}.log"\n`,
        { mode: 0o755 },
      );
    const run = (args) =>
      new Promise((resolve) => {
        const child = spawn(
          process.execPath,
          [path.resolve(import.meta.dirname, "../dist/module-tool.mjs"), ...args],
          { env: { ...process.env, PATH: `${bin}:/usr/bin:/bin`, HOME: home } },
        );
        let stdout = "";
        let stderr = "";
        child.stdout.on("data", (chunk) => (stdout += chunk));
        child.stderr.on("data", (chunk) => (stderr += chunk));
        child.on("exit", (code) => resolve({ code, stdout, stderr }));
      });

    const help = await run(["connect"]);
    assert.equal(help.code, 0);
    assert.match(help.stdout, /connect claude \[--url <hubble-origin>\]/u);
    assert.match(help.stdout, /mcp-server\.mjs/u);
    await assert.rejects(readFile(path.join(directory, "claude.log")), "nothing ran");

    const codex = await run(["connect", "codex", "--url", "http://127.0.0.1:42838"]);
    assert.equal(codex.code, 0, codex.stderr);
    const result = JSON.parse(codex.stdout);
    assert.equal(result.status, "connected");
    assert.deepEqual(result.launch.slice(1), [server, "--url", "http://127.0.0.1:42838"]);
    const asked = (await readFile(path.join(directory, "codex.log"), "utf8")).trim().split("\n");
    assert.equal(asked[0], "mcp remove hubble-modules");
    assert.equal(
      asked[1],
      `mcp add hubble-modules -- ${process.execPath} ${server} --url http://127.0.0.1:42838`,
    );
    assert.match(
      await readFile(path.join(home, ".codex/skills/hubble-module-author/SKILL.md"), "utf8"),
      /^---\nname: hubble-module-author/u,
    );

    const claude = await run(["connect", "claude"]);
    assert.equal(claude.code, 0, claude.stderr);
    const claudeAsked = (await readFile(path.join(directory, "claude.log"), "utf8")).trim().split("\n");
    assert.equal(claudeAsked[1], `mcp add --scope user hubble-modules -- ${process.execPath} ${server}`);
    assert.match(
      await readFile(path.join(home, ".claude/skills/hubble-module-author/references/page-layout.md"), "utf8"),
      /^# The module page layout/u,
    );

    const unknown = await run(["connect", "notepad"]);
    assert.equal(unknown.code, 1);
    assert.match(JSON.parse(unknown.stderr).message, /"notepad" is not a tool this command sets up/u);
    // A tool whose command is not installed gets the line to add by hand.
    await rm(path.join(bin, "codex"));
    const absent = await run(["connect", "codex"]);
    assert.equal(absent.code, 1);
    assert.match(JSON.parse(absent.stderr).message, /The "codex" command is not installed.+add an MCP server named "hubble-modules" that runs: /u);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
