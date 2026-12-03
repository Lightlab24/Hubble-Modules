#!/usr/bin/env node
import { main } from "../dist/module-tool.mjs";
process.exitCode = await main(process.argv.slice(2));
