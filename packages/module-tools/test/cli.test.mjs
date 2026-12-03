// What a developer sees when a command is used wrongly or their project has a mistake.
// Each case here once printed a validator dump, a system error code or a stack trace.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdtemp,
  mkdir,
  open,
  readFile,
  rm,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { helpText, main, runModuleTool } from "../dist/module-tool.mjs";

const tool = path.resolve(import.meta.dirname, "../dist/module-tool.mjs");

async function workspace(run) {
  const directory = await mkdtemp(path.join(tmpdir(), "hubble-cli-test-"));
  try {
    return await run(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
async function starter(directory, id = "test-device") {
  const project = path.join(directory, "project");
  await runModuleTool(["create", project, id]);
  return project;
}
async function replaceIn(file, from, to) {
  const text = await readFile(file, "utf8");
  assert.ok(text.includes(from), `${file} holds ${from}`);
  await writeFile(file, text.replace(from, to));
}
/** Collects what main() writes, as a terminal or as a pipe. */
function capture(isTTY) {
  const io = {
    stdout: { text: "", write: (value) => void (io.stdout.text += value) },
    stderr: {
      text: "",
      isTTY,
      write: (value) => void (io.stderr.text += value),
    },
  };
  return io;
}

test("help is plain text, exits 0, and names every command", async () => {
  for (const args of [["help"], ["--help"], ["-h"]]) {
    const io = capture(false);
    assert.equal(await main(args, io), 0);
    for (const command of [
      "create",
      "build",
      "test",
      "validate",
      "pack",
      "inspect",
      "report",
    ])
      assert.match(io.stdout.text, new RegExp(`^  ${command} `, "mu"));
    assert.equal(io.stderr.text, "");
  }
  const one = capture(false);
  assert.equal(await main(["build", "--help"], one), 0);
  assert.match(one.stdout.text, /build <project-folder>/u);
  // No command at all is a mistake: the help goes to standard error and the exit is 1.
  const none = capture(false);
  assert.equal(await main([], none), 1);
  assert.equal(none.stderr.text, helpText() + "\n");
});

test("a mistyped command or option says so instead of becoming a folder name", async () => {
  await assert.rejects(
    runModuleTool(["frobnicate", "x"]),
    /"frobnicate" is not a command\. Run: node \.\/module-tool\.mjs help/u,
  );
  await assert.rejects(
    runModuleTool(["build", "--fast"]),
    /"--fast" is not an option here/u,
  );
  await assert.rejects(
    runModuleTool(["create", "-x", "my-device"]),
    /looks like an option/u,
  );
  await assert.rejects(
    runModuleTool(["build"]),
    /Usage: node \.\/module-tool\.mjs build <project-folder>/u,
  );
});

test("failure is JSON for a script and plain text for a person at a terminal", async () => {
  const piped = capture(false);
  assert.equal(await main(["build", "/no/such/folder"], piped), 1);
  assert.deepEqual(JSON.parse(piped.stderr.text), {
    status: "failed",
    message:
      'No folder at "/no/such/folder". Give the module project\'s folder, the one that holds package.json.',
  });
  const terminal = capture(true);
  assert.equal(await main(["build", "/no/such/folder"], terminal), 1);
  assert.match(terminal.stderr.text, /^No folder at "\/no\/such\/folder"/u);
});

test("create explains a bad ID and a taken folder, and accepts an empty one", () =>
  workspace(async (directory) => {
    for (const id of ["My Device", "mydevice", "my_device", "9-lives"])
      await assert.rejects(
        runModuleTool(["create", path.join(directory, "x"), id]),
        new RegExp(
          `"${id}" cannot be a module ID\\. Use lowercase words joined by hyphens`,
          "u",
        ),
      );
    const empty = path.join(directory, "empty");
    await mkdir(empty);
    const created = await runModuleTool(["create", empty, "test-device"]);
    assert.equal(created.status, "created");
    assert.match(created.hint, /Next: node \.\/module-tool\.mjs build /u);
    const pkg = JSON.parse(
      await readFile(path.join(empty, "package.json"), "utf8"),
    );
    assert.equal(pkg.hubble.id, "test-device");
    assert.equal(pkg.hubble.name, "Test Device");
    await assert.rejects(
      runModuleTool(["create", empty, "test-device"]),
      /already exists\. create makes a new folder/u,
    );
    const reserved = await runModuleTool([
      "create",
      path.join(directory, "official"),
      "hubble-thing",
    ]);
    assert.equal(reserved.warnings[0].code, "reserved-prefix");
  }));

test("a wrong folder is named as one, whichever command meets it", () =>
  workspace(async (directory) => {
    const file = path.join(directory, "keep.txt");
    await writeFile(file, "x");
    for (const command of ["build", "test", "validate"]) {
      await assert.rejects(
        runModuleTool([command, path.join(directory, "missing")]),
        /No folder at ".+missing"/u,
        command,
      );
      await assert.rejects(
        runModuleTool([command, file]),
        /is a file\. Give the module project's folder|No folder at|not a module project/u,
        command,
      );
    }
    await assert.rejects(
      runModuleTool(["build", directory]),
      /is not a module project: it has no package\.json with src\/index\.ts/u,
    );
    const project = await starter(directory);
    await writeFile(path.join(project, "package.json"), "{ nope");
    await assert.rejects(
      runModuleTool(["build", project]),
      /package\.json in ".+" is not valid JSON/u,
    );
  }));

test("a syntax error names its file and line, even with standard error sent to a file", () =>
  workspace(async (directory) => {
    const project = await starter(directory);
    await writeFile(
      path.join(project, "src/config.ts"),
      (await readFile(path.join(project, "src/config.ts"), "utf8")) +
        "export const broken: = ;\n",
    );
    await assert.rejects(
      runModuleTool(["build", project]),
      /The source did not build:\nsrc\/config\.ts:\d+:\d+: Unexpected "="\n {4}export const broken: = ;/u,
    );
    // esbuild's own printing used to crash here with "RangeError: Invalid array length".
    const log = path.join(directory, "build.log");
    const handle = await open(log, "w");
    try {
      const result = spawnSync(process.execPath, [tool, "build", project], {
        stdio: ["ignore", "ignore", handle.fd],
      });
      assert.equal(result.status, 1);
    } finally {
      await handle.close();
    }
    const written = await readFile(log, "utf8");
    assert.doesNotMatch(written, /RangeError|at Array\.push/u);
    assert.match(JSON.parse(written).message, /src\/config\.ts:\d+:\d+/u);
  }));

test("a manifest mistake is one line saying where and what, not a validator dump", () =>
  workspace(async (directory) => {
    const project = await starter(directory);
    await replaceIn(
      path.join(project, "src/actions.ts"),
      'label: "Set state",',
      "",
    );
    await assert.rejects(runModuleTool(["build", project]), (error) => {
      assert.match(error.message, /^The manifest is not valid:\n- actions\[0\]\.label: /u);
      assert.doesNotMatch(error.message, /"code":|"origin":/u);
      return true;
    });
  }));

test("a manifest file with no default export is called that", () =>
  workspace(async (directory) => {
    const project = await starter(directory);
    await replaceIn(
      path.join(project, "src/manifest.ts"),
      "export default defineModuleManifest(",
      "export const manifest = defineModuleManifest(",
    );
    await assert.rejects(
      runModuleTool(["build", project]),
      /src\/manifest\.ts has no default export/u,
    );
  }));

test("validate and pack warn about an older build, an unknown feature and a low minimum version", () =>
  workspace(async (directory) => {
    const project = await starter(directory);
    await replaceIn(
      path.join(project, "src/manifest.ts"),
      'host: { minimumVersion: "2.0.0" },',
      'host: { minimumVersion: "2.0.0", requiredFeatures: ["module-pagez-v1", "module-controls-v1"] },',
    );
    await runModuleTool(["build", project]);
    const valid = await runModuleTool(["validate", project]);
    assert.deepEqual(
      valid.warnings.map((item) => item.code),
      ["unknown-host-feature", "minimum-version-too-low"],
    );
    assert.match(valid.warnings[0].message, /"module-pagez-v1"/u);
    assert.match(
      valid.warnings[1].message,
      /module-controls-v1 first shipped in Hubble 2\.1\.0.+Set minimumVersion to 2\.1\.0/u,
    );
    assert.match(valid.hint, /is valid, with 2 warnings:/u);
    // The source is touched after the build: what validate reads is now the older build.
    const later = new Date(Date.now() + 5_000);
    await utimes(path.join(project, "src/config.ts"), later, later);
    const stale = await runModuleTool(["validate", project]);
    assert.equal(stale.warnings[0].code, "stale-build");
  }));

test("pack names the file itself, and refuses to overwrite it with a reason", () =>
  workspace(async (directory) => {
    const project = await starter(directory);
    await runModuleTool(["build", project]);
    const cwd = process.cwd();
    process.chdir(directory);
    try {
      const packed = await runModuleTool(["pack", project]);
      assert.equal(
        path.basename(packed.output),
        "test-device-1.0.0.hubble-module",
      );
      assert.match(packed.hint, /Import it in HubDash: Module Connections > Add module/u);
      await assert.rejects(
        runModuleTool(["pack", project]),
        /"test-device-1\.0\.0\.hubble-module" already exists\. A packed file is never overwritten/u,
      );
      await assert.rejects(
        runModuleTool(["pack", project, "out.zip"]),
        /"out\.zip" must end in \.hubble-module/u,
      );
      await assert.rejects(
        runModuleTool(["pack", project, "no/such/place/x.hubble-module"]),
        /its folder does not exist/u,
      );
    } finally {
      process.chdir(cwd);
    }
  }));

test("inspect says what it was given when that is not a module file", () =>
  workspace(async (directory) => {
    const junk = path.join(directory, "junk.hubble-module");
    await writeFile(junk, "not an archive");
    await assert.rejects(
      runModuleTool(["inspect", junk]),
      /is not a \.hubble-module file, or it is damaged/u,
    );
    const empty = path.join(directory, "empty.hubble-module");
    await writeFile(empty, "");
    await assert.rejects(
      runModuleTool(["inspect", empty]),
      /is not a \.hubble-module file, or it is damaged/u,
    );
    const zipped = path.join(directory, "module.zip");
    await writeFile(zipped, Buffer.from("504b0304140000000800", "hex"));
    await assert.rejects(
      runModuleTool(["inspect", zipped]),
      /is a zip file\. Unzip it first/u,
    );
    await assert.rejects(
      runModuleTool(["inspect", directory]),
      /is a folder\. inspect reads a packed \.hubble-module file/u,
    );
    await assert.rejects(
      runModuleTool(["inspect", path.join(directory, "missing.hubble-module")]),
      /No file at ".+missing\.hubble-module"/u,
    );
  }));

test("a page that draws what Hubble supplies is warned about, file by file", () =>
  workspace(async (directory) => {
    const project = await starter(directory);
    await mkdir(path.join(project, "ui"));
    await writeFile(
      path.join(project, "ui/index.html"),
      '<!doctype html><link rel="stylesheet" href="app.css"><form><input type="range"></form><button role="switch"></button><script type="module" src="app.js"></script>',
    );
    await writeFile(
      path.join(project, "src/frontend.css"),
      "body{background:#111;color:#dedede}",
    );
    await writeFile(
      path.join(project, "src/frontend.ts"),
      'import "./frontend.css";\ndocument.body.onclick = () => window.confirm("Sure?");\n',
    );
    const pkgFile = path.join(project, "package.json");
    const pkg = JSON.parse(await readFile(pkgFile, "utf8"));
    pkg.hubble.assets = ["ui/index.html"];
    pkg.hubble.frontend = { "ui/app.js": "src/frontend.ts" };
    await writeFile(pkgFile, JSON.stringify(pkg, null, 2));
    await runModuleTool(["build", project]);
    const { warnings } = await runModuleTool(["validate", project]);
    assert.deepEqual(warnings.map((item) => item.code).sort(), [
      "page-form",
      "page-native-dialog",
      "page-no-theme",
      "page-own-colours",
      "page-own-slider",
      "page-own-switch",
    ]);
    assert.match(
      warnings.find((item) => item.code === "page-native-dialog").message,
      /^src\/frontend\.ts:2 calls a browser dialog/u,
    );
    // Hubble's names with fallbacks, and the stylesheet linked: nothing to say.
    await writeFile(
      path.join(project, "ui/index.html"),
      '<!doctype html><link rel="stylesheet" href="/api/module-controls/theme-v1.css"><link rel="stylesheet" href="app.css"><script type="module" src="app.js"></script>',
    );
    await writeFile(
      path.join(project, "src/frontend.css"),
      "body{background:var(--hubble-sheet,#111);color:var(--hubble-text,#dedede)}.ok{color:#63bc9c}",
    );
    await writeFile(path.join(project, "src/frontend.ts"), 'import "./frontend.css";\n');
    await runModuleTool(["build", project]);
    assert.deepEqual((await runModuleTool(["validate", project])).warnings, []);
  }));

test("tests that never finish, or hold no test, are reported as that", () =>
  workspace(async (directory) => {
    const project = await starter(directory);
    await runModuleTool(["build", project]);
    await writeFile(
      path.join(project, "test/module.test.ts"),
      "export const nothing = true;\n",
    );
    await assert.rejects(
      runModuleTool(["test", project]),
      /none of them holds a test/u,
    );
    await writeFile(
      path.join(project, "test/module.test.ts"),
      'import { test } from "vitest";\ntest("x", () => {});\n',
    );
    await assert.rejects(
      runModuleTool(["test", project]),
      /import "vitest", which is not installed for this project, and the kit never installs anything/u,
    );
    await writeFile(
      path.join(project, "test/module.test.ts"),
      'import { test } from "node:test";\nimport assert from "node:assert/strict";\ntest("fails", () => { assert.equal(1, 2); });\n',
    );
    await assert.rejects(runModuleTool(["test", project]), (error) => {
      assert.match(error.message, /^Tests failed\.\n\n/u);
      // The stack names the author's file, not the temporary bundle.
      assert.match(error.message, /test\/module\.test\.ts:3/u);
      return true;
    });
  }));

test("report prints versions, the module's needs and its warnings, and no paths", () =>
  workspace(async (directory) => {
    const project = await starter(directory);
    const before = await runModuleTool(["report", project]);
    assert.match(before.text, /^Hubble module developer kit report\n/u);
    assert.match(before.text, /Built: no, run build first/u);
    await runModuleTool(["build", project]);
    const report = await runModuleTool(["report", project]);
    assert.match(report.text, /Module: test-device 1\.0\.0 \(folder "project"\)/u);
    assert.match(report.text, /Needs Hubble 2\.0\.0 or newer, module API 1/u);
    assert.match(report.text, /Warnings \(0\): none/u);
    assert.match(report.text, new RegExp(`Node ${process.version} · `, "u"));
    assert.match(report.text, /issues\/new\/choose$/u);
    assert.ok(!report.text.includes(directory), "no full path in the report");
    const unreachable = await runModuleTool([
      "report",
      project,
      "--url",
      "http://127.0.0.1:9",
    ]);
    assert.match(
      unreachable.text,
      /Hubble at http:\/\/127\.0\.0\.1:9: no answer\. Could not reach Hubble/u,
    );
    const json = await runModuleTool(["report", project, "--json"]);
    assert.equal(json.text, undefined);
    assert.equal(json.project.moduleId, "test-device");
    assert.equal((await runModuleTool(["report"])).project, null);
  }));

test("the tool runs through a symlink and with symlinks preserved, never silently doing nothing", () =>
  workspace(async (directory) => {
    // The whole tools folder is reached through a link, as a kit unpacked under /tmp is.
    const linked = path.join(directory, "linked-kit");
    await symlink(path.dirname(path.dirname(tool)), linked);
    const link = path.join(linked, "dist/module-tool.mjs");
    for (const flags of [[], ["--preserve-symlinks-main"]]) {
      const result = spawnSync(process.execPath, [...flags, link, "help"], {
        encoding: "utf8",
      });
      assert.equal(result.status, 0, flags.join(" "));
      assert.match(result.stdout, /^Hubble module tool/u, flags.join(" "));
    }
  }));

test("the shipped tool checks the Node version before anything else runs", async () => {
  const bundle = await readFile(tool, "utf8");
  const check = bundle.indexOf("This kit needs Node.js 22 or newer");
  assert.ok(check >= 0);
  assert.ok(check < bundle.indexOf("import "), "the check is the first statement");
});
