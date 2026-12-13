import { build } from "esbuild";
import { packageNotices } from "./package-notices.mjs";
import { cp, mkdir, chmod, writeFile } from "node:fs/promises";
import path from "node:path";
// Runs before anything else in the bundle, in syntax every Node understands.
const nodeCheck =
  "if (Number(process.versions.node.split('.')[0]) < 22) { console.error('This kit needs Node.js 22 or newer, and this is ' + process.version + '. Install a newer Node.js from https://nodejs.org and run the command again.'); process.exit(1); }";
const root = path.resolve(import.meta.dirname, "../../..");
const output = path.join(root, "packages/module-tools/dist");
await mkdir(output, { recursive: true });
const tool = await build({
  absWorkingDir: root,
  metafile: true,
  entryPoints: [path.join(import.meta.dirname, "module-tool.mjs")],
  outfile: path.join(output, "module-tool.mjs"),
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  external: ["esbuild-wasm"],
  legalComments: "eof",
  banner: { js: nodeCheck },
});
await build({
  entryPoints: Object.fromEntries(
    [
      "index",
      "authoring",
      "testing",
      "frontend",
      "spreadsheet-controls",
      "slider-controls",
      "controls",
      "page-kit",
      "timecode",
      "helper-runtime",
    ].map((name) => [
      name,
      path.join(root, "packages/module-sdk/dist", name + ".js"),
    ]),
  ),
  outdir: path.join(output, "author-sdk"),
  outExtension: { ".js": ".mjs" },
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  legalComments: "eof",
});
// The connector that AI coding tools start. It shares the tool's code and the Node check.
await build({
  absWorkingDir: root,
  entryPoints: [path.join(import.meta.dirname, "mcp-server.mjs")],
  outfile: path.join(output, "mcp-server.mjs"),
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  external: ["esbuild-wasm"],
  legalComments: "eof",
  banner: { js: nodeCheck },
});
await chmod(path.join(output, "mcp-server.mjs"), 0o755);
await cp(path.join(root, "templates"), path.join(output, "templates"), {
  recursive: true,
});
await chmod(path.join(output, "module-tool.mjs"), 0o755);

const client = await build({
  absWorkingDir: root,
  metafile: true,
  entryPoints: [path.join(import.meta.dirname, "service-client.mjs")],
  outfile: path.join(output, "service-client.mjs"),
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  external: ["bufferutil", "utf-8-validate"],
  banner: {
    js:
      nodeCheck +
      " import {createRequire as kitRequire} from 'node:module'; const require = kitRequire(import.meta.url);",
  },
});

await writeFile(
  path.join(output, "THIRD-PARTY-NOTICES.txt"),
  await packageNotices(root, [
    ...Object.keys(tool.metafile.inputs),
    ...Object.keys(client.metafile.inputs),
  ]),
);
