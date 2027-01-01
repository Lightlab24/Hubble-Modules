import { spawnSync } from "node:child_process";
import { readdir, mkdtemp, rm, readFile } from "node:fs/promises";
import { availableParallelism, tmpdir } from "node:os";
import path from "node:path";
import { build } from "esbuild-wasm";
import { bundleOptions } from "./build-project.mjs";
import { exists, readModuleProject } from "./projects.mjs";

// Node runs nearly one test file per core, and a file can start a browser of its own, so a
// large module took the whole machine. Never more than Node's own default on a small one.
const testConcurrency = Math.max(1, Math.min(4, availableParallelism() - 1));
// Longer than an uncapped run needs, because fewer files run at a time.
const testSeconds = 300;
async function testFiles(directory) {
  if (!(await exists(directory))) return [];
  const files = [];
  for (const item of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, item.name);
    if (item.isDirectory()) files.push(...(await testFiles(file)));
    else if (/\.(?:test|spec)\.(?:ts|mjs|js)$/.test(item.name))
      files.push(file);
  }
  return files.sort();
}
async function vitestRoot(directory) {
  for (let current = directory; ; current = path.dirname(current)) {
    if (
      (
        await Promise.all(
          ["ts", "mts", "mjs", "js", "cts", "cjs"].map((extension) =>
            exists(path.join(current, "vitest.config." + extension)),
          ),
        )
      ).some(Boolean)
    )
      return current;
    if (path.dirname(current) === current) return directory;
  }
}
/** A vitest already installed above the project. The tool never installs one. */
async function installedVitest(directory) {
  for (let current = directory; ; current = path.dirname(current)) {
    const binary = path.join(current, "node_modules/.bin/vitest");
    if (await exists(binary)) return binary;
    if (path.dirname(current) === current) return null;
  }
}

/** What the test runner printed, trimmed to what fits in a result. */
function runnerOutput(result) {
  const text = `${result.stdout ?? ""}${result.stderr ?? ""}`.trim();
  return text.length > 12_000
    ? `${text.slice(0, 4_000)}\n…\n${text.slice(-8_000)}`
    : text;
}

function failure(result, seconds) {
  const output = runnerOutput(result);
  if (result.error?.code === "ETIMEDOUT")
    return new Error(
      `The tests did not finish within ${seconds} seconds, so they were stopped. Something is usually still open: a socket, a server or a timer that a test did not close.${output ? `\n\n${output}` : ""}`,
    );
  return new Error(
    result.error ? result.error.message : `Tests failed.\n\n${output}`,
  );
}

export async function testProject(directory) {
  const root = path.resolve(directory);
  await readModuleProject(root);
  const legacy = path.join(root, "module.test.mjs");
  let files = (await exists(legacy))
    ? [legacy]
    : await testFiles(path.join(root, "test"));
  if (!files.length)
    throw new Error(
      "No module tests found. Add test/<name>.test.ts (or module.test.mjs in a legacy project); a module is not qualified without one.",
    );
  if (
    (await Promise.all(files.map((file) => readFile(file, "utf8")))).some(
      (source) => /from\s+['"]vitest['"]/.test(source),
    )
  ) {
    const vitest = await installedVitest(root);
    if (!vitest)
      throw new Error(
        'These tests import "vitest", which is not installed for this project, and the kit never installs anything. Write them with node:test, as the starter does, or install the project\'s own dependencies and run this again.',
      );
    const result = spawnSync(vitest, ["run", ...files], {
      cwd: await vitestRoot(root),
      timeout: 120_000,
      encoding: "utf8",
      maxBuffer: 4 * 1024 * 1024,
    });
    if (result.error || result.status !== 0) throw failure(result, 120);
    return { status: "passed", output: result.stdout };
  }
  const temporary = await mkdtemp(path.join(tmpdir(), "hubble-module-tests-"));
  try {
    const entries = Object.fromEntries(
      files.map((file, index) => [`test-${index}`, file]),
    );
    await build({
      ...(await bundleOptions(root)),
      entryPoints: entries,
      outdir: temporary,
      outExtension: { ".js": ".mjs" },
      // A failing test then names the line in src/ or test/, not in the bundle.
      sourcemap: "inline",
    });
    files = Object.keys(entries).map((name) =>
      path.join(temporary, name + ".mjs"),
    );
    const result = spawnSync(
      process.execPath,
      [
        "--enable-source-maps",
        "--test",
        `--test-concurrency=${testConcurrency}`,
        ...files,
      ],
      {
        cwd: root,
        timeout: testSeconds * 1000,
        encoding: "utf8",
        maxBuffer: 2 * 1024 * 1024,
        env: {
          PATH: process.env.PATH,
          ...(process.env.TMPDIR ? { TMPDIR: process.env.TMPDIR } : {}),
        },
      },
    );
    if (result.error || result.status !== 0) throw failure(result, testSeconds);
    const total = /^(?:#|ℹ) tests (\d+)$/mu.exec(result.stdout)?.[1];
    // Node counts a file that holds no test as one passing test named after the file.
    const emptyFiles = (
      result.stdout.match(/^# Subtest: .*test-\d+\.mjs$/gmu) ?? []
    ).length;
    const ran = total === undefined ? undefined : Number(total) - emptyFiles;
    if (ran === 0)
      throw new Error(
        "The test files ran, and none of them holds a test. Add at least one test(…) that exercises the module.",
      );
    return {
      status: "passed",
      ...(ran === undefined ? {} : { tests: ran }),
      output: result.stdout,
    };
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}
