// Hooks an AI coding tool up to this kit: registers the kit's connector with it and
// gives it the module-author skill. Runs only when asked for by name.
import { spawnSync } from "node:child_process";
import { cp, mkdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { exists } from "./projects.mjs";

export const CONNECTOR_NAME = "hubble-modules";
const server = path.join(import.meta.dirname, "mcp-server.mjs");

/** Where the kit keeps the skill: beside the tool in a kit, at the top of a checkout. */
async function skillFolder() {
  for (const base of [
    import.meta.dirname,
    path.resolve(import.meta.dirname, "../../.."),
  ]) {
    const folder = path.join(base, "skills/hubble-module-author");
    if (await exists(path.join(folder, "SKILL.md"))) return folder;
  }
  return null;
}

const tools = {
  claude: {
    label: "Claude Code",
    command: "claude",
    skills: ".claude/skills",
    add: (launch) => [
      "mcp",
      "add",
      "--scope",
      "user",
      CONNECTOR_NAME,
      "--",
      ...launch,
    ],
    remove: ["mcp", "remove", "--scope", "user", CONNECTOR_NAME],
  },
  codex: {
    label: "Codex (the app, the CLI and the IDE extension share one setup)",
    command: "codex",
    skills: ".codex/skills",
    add: (launch) => ["mcp", "add", CONNECTOR_NAME, "--", ...launch],
    remove: ["mcp", "remove", CONNECTOR_NAME],
  },
};

const quote = (value) =>
  /^[A-Za-z0-9_./:=@-]+$/u.test(value) ? value : `'${value.replaceAll("'", "'\\''")}'`;

/** The command that starts the connector, with the Hubble it should use when one is given. */
export function connectorLaunch(url) {
  return [process.execPath, server, ...(url ? ["--url", url] : [])];
}

/** What `connect` with no tool named prints: how to hook each one up, changing nothing. */
export function connectHelp(url) {
  const launch = connectorLaunch(url);
  return [
    "Connect an AI coding tool to this kit. It then has the kit's commands, the running",
    "Hubble and the module rules as tools of its own.",
    "",
    "  connect claude [--url <hubble-origin>]   Claude Code",
    "  connect codex  [--url <hubble-origin>]   Codex app, CLI and IDE extension",
    "",
    "Each registers the connector with that tool and copies the module-author skill into",
    "its skills folder. Give --url so the tool can load modules into that Hubble, such as",
    "--url http://127.0.0.1:42838.",
    "",
    "Claude Desktop, Cursor and other tools that take an MCP server: add one named",
    `"${CONNECTOR_NAME}" that runs this command:`,
    "",
    `  ${launch.map(quote).join(" ")}`,
  ].join("\n");
}

export async function connectTool({ tool, url, home = os.homedir(), run = spawnSync }) {
  const target = tools[tool];
  if (!target)
    throw new Error(
      `"${tool}" is not a tool this command sets up. Use claude or codex, or run connect with no name to see the command for any other tool.`,
    );
  const launch = connectorLaunch(url);
  // Replace an older registration, which would point at an older kit folder.
  run(target.command, target.remove, { encoding: "utf8" });
  const added = run(target.command, target.add(launch), { encoding: "utf8" });
  if (added.error?.code === "ENOENT")
    throw new Error(
      `The "${target.command}" command is not installed, so ${target.label} could not be set up from here. In that tool, add an MCP server named "${CONNECTOR_NAME}" that runs: ${launch.map(quote).join(" ")}`,
    );
  if (added.status !== 0)
    throw new Error(
      `${target.command} did not register the connector: ${(added.stderr || added.stdout || "no reason given").trim()}`,
    );
  const skill = await skillFolder();
  let skillCopied = null;
  if (skill) {
    skillCopied = path.join(home, target.skills, "hubble-module-author");
    await mkdir(path.dirname(skillCopied), { recursive: true });
    await rm(skillCopied, { recursive: true, force: true });
    await cp(skill, skillCopied, { recursive: true });
  }
  return {
    status: "connected",
    tool,
    connector: CONNECTOR_NAME,
    launch,
    url: url ?? null,
    skill: skillCopied,
    hint: [
      `${target.label} now has the "${CONNECTOR_NAME}" connector${skillCopied ? " and the module-author skill" : ""}.`,
      url
        ? `It will load modules into the Hubble at ${url}.`
        : "No Hubble address was given, so it will ask for one before loading a module. Run connect again with --url to set it.",
      'Start a new session there and say: "Build a Hubble module for my <device>."',
    ].join("\n"),
  };
}
