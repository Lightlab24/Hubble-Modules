import { readFile, writeFile, lstat, stat, readdir } from "node:fs/promises";
import path from "node:path";
import {
  createModulePackage,
  inspectModulePackage,
  MAX_MODULE_ARCHIVE_BYTES,
} from "@hubble/module-sdk/package";
import {
  createProject,
  exists,
  projectMetadata,
  readModuleProject,
} from "./projects.mjs";
import { buildProject } from "./build-project.mjs";
import { testProject } from "./test-project.mjs";
import { explainFailure } from "./explain.mjs";
import { manifestWarnings, pageWarnings } from "./lint-project.mjs";
import { failOnPageKitErrors, pageKitFindings } from "./lint-page-kit.mjs";
import { buildReport } from "./report.mjs";
import { loadProject } from "./hubble.mjs";
import { prepareSubmission } from "./submit.mjs";
import { connectHelp, connectTool } from "./connect.mjs";

export { readModuleProject };

const TOOL = "node ./module-tool.mjs";
const commands = {
  create: {
    usage: "create <new-folder> <module-id>",
    summary: "Make a working starter module in a new folder.",
    arguments: [2],
  },
  build: {
    usage: "build <project-folder>",
    summary: "Compile the project into dist/. Runs your source.",
    arguments: [1],
  },
  test: {
    usage: "test <project-folder>",
    summary: "Run the project's tests. Runs your source.",
    arguments: [1],
  },
  validate: {
    usage: "validate <project-folder>",
    summary: "Check the built module and list warnings. Runs nothing.",
    arguments: [1],
  },
  pack: {
    usage: "pack <project-folder> [new-file.hubble-module]",
    summary:
      "Write the .hubble-module file to import in Hubble. The name defaults to <module-id>-<version>.hubble-module.",
    arguments: [1, 2],
  },
  inspect: {
    usage: "inspect <file.hubble-module>",
    summary: "Read a packed module without running any of its code.",
    arguments: [1],
  },
  load: {
    usage: "load <project-folder> --url <hubble-origin>",
    summary:
      "Build the project and run it in that Hubble. Run it again after each change.",
    arguments: [1],
    options: { url: "value" },
  },
  submit: {
    usage: "submit <project-folder> [--open]",
    summary:
      "Check and pack the module and fill in the GitHub submission form. Posts nothing.",
    arguments: [1],
    options: { open: "flag" },
  },
  connect: {
    usage: "connect [claude|codex] [--url <hubble-origin>]",
    summary:
      "Give Claude or Codex the kit's commands, the running Hubble and the module rules.",
    arguments: [0, 1],
    options: { url: "value" },
  },
  report: {
    usage: "report [project-folder] [--url <hubble-origin>]",
    summary: "Print the facts a problem report needs, ready to paste.",
    arguments: [0, 1],
    options: { url: "value", json: "flag" },
  },
  help: {
    usage: "help",
    summary: "Show this list.",
    arguments: [0],
  },
};

export function helpText() {
  const width = Math.max(
    ...Object.values(commands).map((item) => item.usage.length),
  );
  return [
    "Hubble module tool",
    "",
    `Usage: ${TOOL} <command>`,
    "",
    ...Object.values(commands).map(
      (item) => `  ${item.usage.padEnd(width)}  ${item.summary}`,
    ),
    "",
    "A new module, start to finish:",
    `  ${TOOL} create ../my-device my-device`,
    `  ${TOOL} build ../my-device`,
    `  ${TOOL} test ../my-device`,
    `  ${TOOL} validate ../my-device`,
    `  ${TOOL} load ../my-device --url http://127.0.0.1:42838`,
    `  ${TOOL} submit ../my-device --open`,
    "",
    "Or let Claude or Codex do it: run connect, then ask it to build your module.",
    "",
    "Each command prints its result as JSON and exits nonzero when it fails.",
    "Guides: README.md and docs/getting-started.md in this folder.",
    "Problems: https://github.com/Lightlab24/Hubble-Modules/issues/new/choose",
  ].join("\n");
}

class UsageError extends Error {}

/** Splits `--name value` options from the plain arguments. */
function parseArguments(args, allowed) {
  const options = {};
  const values = [];
  for (let index = 0; index < args.length; index++) {
    const item = args[index];
    if (item.startsWith("--")) {
      const name = item.slice(2);
      if (!(name in allowed))
        throw new UsageError(
          `"${item}" is not an option here. Run: ${TOOL} help`,
        );
      if (allowed[name] === "value") {
        const value = args[++index];
        if (value === undefined)
          throw new UsageError(`${item} needs a value after it.`);
        options[name] = value;
      } else options[name] = true;
    } else if (item.startsWith("-") && item.length > 1)
      throw new UsageError(
        `"${item}" looks like an option, and this command takes none. Run: ${TOOL} help`,
      );
    else values.push(item);
  }
  return { options, values };
}

/** True when any source file is newer than the build it was made into. */
async function buildIsStale(root) {
  const built = await stat(path.join(root, "dist/hubble-module.json")).catch(
    () => null,
  );
  if (!built) return false;
  const newer = async (directory) => {
    if (!(await exists(directory))) return false;
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (await newer(file)) return true;
      } else if ((await stat(file)).mtimeMs > built.mtimeMs) return true;
    }
    return false;
  };
  return (
    (await newer(path.join(root, "src"))) ||
    (await newer(path.join(root, "ui"))) ||
    (await stat(path.join(root, "package.json")).catch(() => null))?.mtimeMs >
      built.mtimeMs
  );
}

async function projectWarnings(directory, manifest) {
  const { root, pkg } = await projectMetadata(directory);
  // The page kit's checks have levels: an error fails validate and pack here, before
  // anything is written; warnings and the list of declared exceptions go on with the rest.
  const kit = await pageKitFindings(root, pkg, manifest);
  failOnPageKitErrors(kit, manifest.id);
  const warnings = [
    ...manifestWarnings(manifest),
    ...(await pageWarnings(root, pkg)),
    ...kit,
  ];
  if (await buildIsStale(root))
    warnings.unshift({
      code: "stale-build",
      message:
        "The source changed after the last build, so this is the older build. Run build again before you pack or import it.",
    });
  return warnings;
}

function summary(inspected) {
  return {
    status: "valid",
    moduleId: inspected.manifest.id,
    version: inspected.manifest.version,
    apiVersion: inspected.manifest.apiVersion,
    digest: inspected.digest,
    archiveBytes: inspected.archiveBytes,
    expandedBytes: inspected.expandedBytes,
    files: [...inspected.files.keys()],
    manifest: inspected.manifest,
    actions: inspected.manifest.actions.map((action) => action.id),
    feedback: inspected.manifest.feedback.map((item) => item.id),
    origin: "local",
    activation: "not-requested",
  };
}

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** Runs one command and returns its result. Throws with a message a person can act on. */
export async function runModuleTool(args) {
  const [command, ...rest] = args;
  if (command === undefined)
    throw new UsageError(`No command given.\n\n${helpText()}`);
  if (["help", "--help", "-h"].includes(command))
    return { status: "help", text: helpText() };
  const definition = commands[command];
  if (!definition)
    throw new UsageError(
      `"${command}" is not a command. Run: ${TOOL} help`,
    );
  if (rest.some((item) => item === "--help" || item === "-h"))
    return {
      status: "help",
      text: `Usage: ${TOOL} ${definition.usage}\n${definition.summary}`,
    };
  try {
    const { options, values } = parseArguments(rest, definition.options ?? {});
    if (!definition.arguments.includes(values.length))
      throw new UsageError(`Usage: ${TOOL} ${definition.usage}`);
    return await run(command, values, options);
  } catch (error) {
    if (error instanceof UsageError) throw error;
    const explained = new Error(explainFailure(error, command, rest), {
      cause: error,
    });
    throw explained;
  }
}

async function run(command, values, options) {
  const [input, output] = values;
  if (command === "load")
    return loadProject({ directory: input, url: options.url });
  if (command === "submit")
    return prepareSubmission({ directory: input, open: options.open === true });
  if (command === "connect")
    return input
      ? connectTool({ tool: input, url: options.url })
      : { status: "help", text: connectHelp(options.url) };
  if (command === "report") {
    const report = await buildReport({ directory: input, url: options.url });
    return options.json ? { ...report, text: undefined } : report;
  }
  if (command === "create") {
    if (output === "hubble-mock")
      throw new Error("Mock is a test fixture, not an authorable Hubble module");
    const created = await createProject(input, output);
    return {
      ...created,
      ...(output.startsWith("hubble-")
        ? {
            warnings: [
              {
                code: "reserved-prefix",
                message: `IDs that start with "hubble-" are used by modules that ship with Hubble. Use your own prefix, such as your company or the device maker, unless this is one of those.`,
              },
            ],
          }
        : {}),
      hint: `Created ${created.moduleId} in ${created.directory}. Next: ${TOOL} build ${input}`,
    };
  }
  if (command === "build") {
    const built = await buildProject(input);
    return {
      ...built,
      hint: `Built ${built.moduleId ?? "the module"}${built.version ? ` ${built.version}` : ""}${built.warnings?.length ? ` with ${plural(built.warnings.length, "warning")}` : ""}. Next: ${TOOL} test ${input}`,
    };
  }
  if (command === "test") {
    const tested = await testProject(input);
    return {
      ...tested,
      hint: `Tests passed. Next: ${TOOL} validate ${input}`,
    };
  }
  if (command === "inspect") {
    const info = await lstat(input);
    if (info.isDirectory())
      throw new Error(
        `"${input}" is a folder. inspect reads a packed .hubble-module file. To check a project folder, run: validate ${input}`,
      );
    if (!info.isFile() || info.isSymbolicLink())
      throw new Error(
        `"${input}" is a link or a special file. Give the .hubble-module file itself.`,
      );
    if (info.size > MAX_MODULE_ARCHIVE_BYTES)
      throw new Error(
        `"${input}" is larger than the ${MAX_MODULE_ARCHIVE_BYTES / (1024 * 1024)} MB limit for a module.`,
      );
    const bytes = await readFile(input);
    if (bytes.subarray(0, 2).toString("latin1") === "PK")
      throw new Error(
        `"${input}" is a zip file. Unzip it first, then inspect the .hubble-module file inside.`,
      );
    const inspected = summary(inspectModulePackage(bytes));
    return {
      ...inspected,
      hint: `${inspected.moduleId} ${inspected.version}: ${plural(inspected.actions.length, "action")}, ${plural(inspected.files.length, "file")}. Nothing in it was run.`,
    };
  }
  // validate and pack
  const { manifest, files } = await readModuleProject(input);
  if (manifest.id === "hubble-mock")
    throw new Error(
      "Mock is a test fixture and cannot be packaged for distribution",
    );
  const archive = createModulePackage(manifest, files);
  const inspected = summary(inspectModulePackage(archive));
  const warnings = await projectWarnings(input, manifest);
  if (command === "validate")
    return {
      ...inspected,
      warnings,
      hint: `${manifest.id} ${manifest.version} is valid${warnings.length ? `, with ${plural(warnings.length, "warning")}:\n${warnings.map((item) => `- ${item.message}`).join("\n")}\nFix them, then` : "."} Next: ${TOOL} pack ${input}`,
    };
  const file = output ?? `${manifest.id}-${manifest.version}.hubble-module`;
  if (!file.endsWith(".hubble-module"))
    throw new Error(
      `"${file}" must end in .hubble-module, the kind of file Hubble imports.`,
    );
  await writeFile(file, archive, { flag: "wx" });
  return {
    ...inspected,
    warnings,
    output: path.resolve(file),
    hint: `Packed ${manifest.id} ${manifest.version} as ${path.resolve(file)}${warnings.length ? `\n${plural(warnings.length, "warning")}:\n${warnings.map((item) => `- ${item.message}`).join("\n")}` : ""}\nImport it in HubDash: Module Connections > Add module > Import a module file.`,
  };
}

/**
 * The command-line entry. Results go to standard output as JSON, so scripts and agents
 * can read them. A person at a terminal also gets one plain line on standard error
 * saying what happened and what to run next, and plain text instead of JSON on failure.
 */
export async function main(args, io = process) {
  const plain = io.stderr.isTTY === true;
  if (args.length === 0) {
    io.stderr.write(helpText() + "\n");
    return 1;
  }
  try {
    const result = await runModuleTool(args);
    if (result.status === "help") {
      io.stdout.write(result.text + "\n");
      return 0;
    }
    if (result.status === "reported" && result.text !== undefined) {
      io.stdout.write(result.text + "\n");
      return 0;
    }
    const { hint, ...printed } = result;
    io.stdout.write(JSON.stringify(printed, null, 2) + "\n");
    if (plain && hint) io.stderr.write(`\n${hint}\n`);
    return 0;
  } catch (error) {
    const message = error?.message || String(error);
    io.stderr.write(
      plain
        ? `${message}\n`
        : JSON.stringify({ status: "failed", message }) + "\n",
    );
    return 1;
  }
}
