// Runs the page kit's checks (hubble-module validate runs the same ones) on one folder and
// prints every finding, most severe first. For a module folder it reads the built manifest;
// for any other folder with page sources under src/ or ui/, such as a shared package that
// several modules build their page from, it checks the sources as a page.
//
// Usage: node scripts/page-kit-check.mjs <folder> [--require] [--json]
// --require checks as if the kit were required, to list what a migration has to change.
// Exits 1 when a finding is an error.
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  pageKitErrors,
  pageKitFindings,
} from "../packages/module-tools/src/lint-page-kit.mjs";
import { PAGE_KIT_FEATURE } from "../packages/module-tools/src/page-kit-data.mjs";

const args = process.argv.slice(2);
const folder = args.find((item) => !item.startsWith("--"));
if (!folder) {
  console.error(
    "Usage: node scripts/page-kit-check.mjs <folder> [--require] [--json]",
  );
  process.exit(2);
}
const root = path.resolve(folder);
const json = async (file) =>
  JSON.parse(await readFile(path.join(root, file), "utf8").catch(() => "null"));
const pkg = await json("package.json");
const manifest = await json("dist/hubble-module.json");
const isModule = Boolean(pkg?.hubble?.frontend || pkg?.hubble?.assets);
const features = manifest?.host?.requiredFeatures ?? [];
const findings = await pageKitFindings(
  root,
  isModule ? pkg : { hubble: { frontend: { page: "src" } } },
  args.includes("--require")
    ? { host: { requiredFeatures: [...features, PAGE_KIT_FEATURE] } }
    : manifest,
);
const order = { error: 0, warning: 1, info: 2 };
findings.sort((a, b) => order[a.level] - order[b.level]);
if (args.includes("--json")) console.log(JSON.stringify(findings, null, 2));
else {
  for (const item of findings)
    console.log(`${item.level.padEnd(7)} [${item.code}] ${item.message}`);
  const count = (level) =>
    findings.filter((item) => item.level === level).length;
  console.log(
    `${isModule ? (manifest ? "module" : "module, not built: the kit counts as not required") : "page sources"}; kit ${
      args.includes("--require") || features.includes(PAGE_KIT_FEATURE)
        ? "required"
        : "not required"
    }: ${count("error")} errors, ${count("warning")} warnings, ${count("info")} declared exceptions`,
  );
}
process.exit(pageKitErrors(findings).length ? 1 : 0);
