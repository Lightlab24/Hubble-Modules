#!/usr/bin/env node
// The kit's connector: a local MCP server that gives an AI coding tool the kit's commands,
// the running Hubble and the module-author rules. It speaks JSON-RPC over standard input
// and output, one message per line, so nothing else may ever be written to standard output.
import { realpathSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { MODULE_HOST_FEATURE_CATALOG } from "@hubble/module-sdk";
import { hubbleStatus, loadProject, moduleLogs } from "./hubble.mjs";
import { runModuleTool } from "./tool.mjs";
import { exists } from "./projects.mjs";
import { prepareSubmission } from "./submit.mjs";

const PROTOCOLS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const SERVER = { name: "hubble-modules", version: "1.0.0" };

/** The kit's folder: beside this file in a kit, the repository's top in a checkout. */
async function kitRoot() {
  for (const base of [
    import.meta.dirname,
    path.resolve(import.meta.dirname, "../../.."),
  ])
    if (await exists(path.join(base, "skills/hubble-module-author/SKILL.md")))
      return base;
  return import.meta.dirname;
}

const folder = {
  type: "string",
  description: "The module project's folder: the one that holds package.json. An absolute path.",
};
const hubbleUrl = {
  type: "string",
  description:
    "The Hubble to use, such as http://127.0.0.1:42838. Leave out to use the one this connector was set up with.",
};

/** Every tool, with what the person sees it do. `hubble` marks the ones that reach a Hubble. */
function toolList(defaultUrl) {
  const url = (given) => {
    const chosen = given ?? defaultUrl;
    if (!chosen)
      throw new Error(
        "No Hubble address is set. Ask the person for it (it is usually http://127.0.0.1:42838 on the computer that runs Hubble) and pass it as url.",
      );
    return chosen;
  };
  return [
    {
      name: "read_guide",
      description:
        "The Hubble module rules. Call with no name first: it returns the module-author skill's index, which says what to read for each kind of work. Then call with a name such as 'contract', 'matrix', 'page-layout' or 'host-features' before writing that part. Read these before writing any module code.",
      inputSchema: {
        type: "object",
        properties: {
          name: {
            type: "string",
            description:
              "A reference's name without .md, 'examples' for the list of working examples, or 'getting-started'. Leave out for the index.",
          },
        },
      },
      readOnly: true,
      run: async ({ name }) => readGuide(name),
    },
    {
      name: "create_module",
      description:
        "Makes a working starter module in a new folder. The module ID is lowercase words joined by hyphens, such as acme-switcher.",
      inputSchema: {
        type: "object",
        properties: {
          folder: { ...folder, description: "A new folder to create. An absolute path." },
          moduleId: { type: "string", description: "Such as acme-switcher." },
        },
        required: ["folder", "moduleId"],
      },
      run: async ({ folder, moduleId }) => {
        const { hint: _, ...created } = await runModuleTool([
          "create",
          folder,
          moduleId,
        ]);
        return {
          ...created,
          next: "Call read_guide, change the starter into the module, then run check_module.",
        };
      },
    },
    {
      name: "check_module",
      description:
        "Builds the project, runs its tests and validates it, and returns every error and warning. Run it after each change and fix what it reports before loading or submitting.",
      inputSchema: { type: "object", properties: { folder }, required: ["folder"] },
      run: async ({ folder }) => {
        const built = await runModuleTool(["build", folder]);
        const tested = await runModuleTool(["test", folder]);
        const valid = await runModuleTool(["validate", folder]);
        return {
          status: "checked",
          moduleId: valid.moduleId,
          version: valid.version,
          tests: tested.tests ?? null,
          warnings: [...(built.warnings ?? []), ...(valid.warnings ?? [])],
          actions: valid.actions,
          feedback: valid.feedback,
          requiredFeatures: valid.manifest.host?.requiredFeatures ?? [],
        };
      },
    },
    {
      name: "hubble_status",
      description:
        "What the running Hubble is: its version, the features it offers modules, and the modules in the workspace it has open, with whether each is running and from which folder.",
      inputSchema: { type: "object", properties: { url: hubbleUrl } },
      readOnly: true,
      hubble: true,
      run: ({ url: given }) => hubbleStatus(url(given)),
    },
    {
      name: "load_module",
      description:
        "Builds the project and puts it to work in the running Hubble. Use it the first time and again after every change: it is how a change reaches Hubble. A module with no device connection is added to the open workspace by itself. A device module is put in Hubble's list the first time, and the person adds it once from Module Connections > Add module to give it its settings; after that this tool reloads it. It changes the workspace Hubble has open and restarts that module, so use it only on a Hubble the person said to use, and never on one that is running a live show unless they say so.",
      inputSchema: {
        type: "object",
        properties: { folder, url: hubbleUrl },
        required: ["folder"],
      },
      hubble: true,
      run: ({ folder, url: given }) =>
        loadProject({ directory: folder, url: url(given) }),
    },
    {
      name: "module_logs",
      description:
        "What Hubble observed from the loaded module: its starts, errors and action results, newest last. Read it when the module does not start or an action fails.",
      inputSchema: {
        type: "object",
        properties: { folder, url: hubbleUrl },
        required: ["folder"],
      },
      readOnly: true,
      hubble: true,
      run: ({ folder, url: given }) =>
        moduleLogs({ directory: folder, url: url(given) }),
    },
    {
      name: "prepare_submission",
      description:
        "Checks and packs the module and fills in the GitHub form that sends it to the Hubble team. It posts nothing: with open true it opens the filled-in form in the person's browser and shows the file to drag in, and the person presses Submit. Ask the person before opening it.",
      inputSchema: {
        type: "object",
        properties: {
          folder,
          open: {
            type: "boolean",
            description: "Open the form in the browser and show the file in Finder.",
          },
        },
        required: ["folder"],
      },
      run: ({ folder, open }) =>
        prepareSubmission({ directory: folder, open: open === true }),
    },
    {
      name: "kit_report",
      description:
        "The versions and facts a problem report needs, as text to paste into a GitHub issue. Use it when a kit command or Hubble itself misbehaves.",
      inputSchema: { type: "object", properties: { folder, url: hubbleUrl } },
      readOnly: true,
      run: async ({ folder, url: given }) => {
        const chosen = given ?? defaultUrl;
        const report = await runModuleTool([
          "report",
          ...(folder ? [folder] : []),
          ...(chosen ? ["--url", chosen] : []),
        ]);
        return report.text;
      },
    },
  ];
}

async function readGuide(name) {
  const root = await kitRoot();
  const skill = path.join(root, "skills/hubble-module-author");
  if (!name) return readFile(path.join(skill, "SKILL.md"), "utf8");
  if (name === "examples") {
    const folder = path.join(root, "examples");
    const names = (await exists(folder)) ? (await readdir(folder)).sort() : [];
    const lines = [];
    for (const item of names) {
      const readme = await readFile(
        path.join(folder, item, "README.md"),
        "utf8",
      ).catch(() => "");
      const first = readme
        .split("\n")
        .find((line) => line.trim() && !line.startsWith("#"));
      lines.push(`- ${item}: ${first?.trim() ?? "see its src/ folder"}`);
    }
    return `Working examples, in ${folder}. Read one's src/ before writing the same thing.\n\n${lines.join("\n")}`;
  }
  if (name === "host-features" && !(await exists(path.join(skill, "references/host-features.md"))))
    return MODULE_HOST_FEATURE_CATALOG.map(
      (item) => `${item.id} (Hubble ${item.since}): ${item.summary}`,
    ).join("\n");
  if (!/^[a-z0-9-]+$/u.test(name))
    throw new Error(`"${name}" is not a guide name. Call read_guide with no name for the index.`);
  for (const file of [
    path.join(skill, "references", `${name}.md`),
    path.join(root, "docs", `${name}.md`),
  ])
    if (await exists(file)) return readFile(file, "utf8");
  const known = (await readdir(path.join(skill, "references")).catch(() => []))
    .filter((item) => item.endsWith(".md"))
    .map((item) => item.slice(0, -3));
  throw new Error(
    `There is no guide named "${name}". The guides are: ${known.join(", ")}, examples, getting-started.`,
  );
}

const text = (value) =>
  typeof value === "string" ? value : JSON.stringify(value, null, 2);

export function createConnector({ url } = {}) {
  const tools = toolList(url);
  const byName = new Map(tools.map((tool) => [tool.name, tool]));
  // One tool at a time: two commands on the same folder or the same Hubble must not overlap.
  let last = Promise.resolve();
  const inTurn = (work) => {
    const result = last.then(work, work);
    last = result.catch(() => undefined);
    return result;
  };
  return async function handle(method, params = {}) {
    if (method === "initialize")
      return {
        protocolVersion: PROTOCOLS.includes(params.protocolVersion)
          ? params.protocolVersion
          : PROTOCOLS[0],
        capabilities: { tools: {} },
        serverInfo: SERVER,
        instructions:
          "Tools for building a Hubble module. Call read_guide first and follow it. After each change run check_module, then load_module to see it in the running Hubble. Never send commands to real equipment or load into a Hubble running a live show unless the person says to. Use prepare_submission when the person wants to send the module to the Hubble team.",
      };
    if (method === "ping") return {};
    if (method === "tools/list")
      return {
        tools: tools.map((tool) => ({
          name: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema,
          annotations: {
            readOnlyHint: tool.readOnly === true,
            openWorldHint: tool.hubble === true,
          },
        })),
      };
    if (method === "tools/call") {
      const tool = byName.get(params.name);
      if (!tool)
        throw Object.assign(new Error(`Unknown tool: ${params.name}`), {
          code: -32602,
        });
      try {
        const result = await inTurn(() => tool.run(params.arguments ?? {}));
        const { hint, ...rest } =
          result && typeof result === "object" ? result : { value: result };
        return {
          content: [
            {
              type: "text",
              text:
                typeof result === "string"
                  ? result
                  : `${hint ? `${hint}\n\n` : ""}${text(rest)}`,
            },
          ],
        };
      } catch (error) {
        // A failed command is a result the model should read and act on, not a protocol fault.
        return {
          content: [{ type: "text", text: error?.message || String(error) }],
          isError: true,
        };
      }
    }
    throw Object.assign(new Error(`Method not found: ${method}`), {
      code: -32601,
    });
  };
}

export function serve({ input = process.stdin, output = process.stdout, url } = {}) {
  const handle = createConnector({ url });
  const send = (message) => output.write(JSON.stringify(message) + "\n");
  const lines = readline.createInterface({ input, crlfDelay: Infinity });
  lines.on("line", (line) => {
    if (!line.trim()) return;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
      return;
    }
    // A message with no id is a notification, which is never answered.
    if (!message || typeof message !== "object" || message.id === undefined) return;
    void handle(message.method, message.params).then(
      (result) => send({ jsonrpc: "2.0", id: message.id, result }),
      (error) =>
        send({
          jsonrpc: "2.0",
          id: message.id,
          error: { code: error?.code ?? -32603, message: error?.message || String(error) },
        }),
    );
  });
  return lines;
}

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
  const at = process.argv.indexOf("--url");
  serve({ url: at >= 0 ? process.argv[at + 1] : undefined });
}
