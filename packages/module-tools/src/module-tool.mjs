#!/usr/bin/env node
// The command-line entry. The commands themselves are in tool.mjs, which the connector
// also uses, so that starting the connector never runs a command by mistake.
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { main } from "./tool.mjs";

export { helpText, main, readModuleProject, runModuleTool } from "./tool.mjs";

/** Whether this file is the program being run, through any symlink or Node option. */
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
if (invokedDirectly()) process.exitCode = await main(process.argv.slice(2));
