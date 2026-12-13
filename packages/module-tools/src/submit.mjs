// Getting a finished module to the Hubble team: check it, pack it, and fill in the GitHub
// submission form. Nothing is posted here. A person presses Submit on GitHub.
import { spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  createModulePackage,
  inspectModulePackage,
} from "@hubble/module-sdk/package";
import { buildProject } from "./build-project.mjs";
import { manifestWarnings, pageWarnings } from "./lint-project.mjs";
import { failOnPageKitErrors, pageKitFindings } from "./lint-page-kit.mjs";
import { exists, projectMetadata, readModuleProject } from "./projects.mjs";
import { testProject } from "./test-project.mjs";

export const SUBMISSION_FORM =
  "https://github.com/Lightlab24/Hubble-Modules/issues/new?template=module-submission.yml";

/** The project's public repository and exact commit, when it has them. */
function sourceOf(root) {
  const git = (...args) => {
    const result = spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
    return result.status === 0 ? result.stdout.trim() : null;
  };
  // Only a repository whose top folder is this project describes this project. One that
  // merely contains it, such as a checkout the kit was unpacked into, is someone else's.
  const top = git("rev-parse", "--show-toplevel");
  if (top === null || realpathSync(top) !== realpathSync(root)) return null;
  const remote = git("remote", "get-url", "origin");
  const commit = git("rev-parse", "HEAD");
  if (!remote || !commit) return null;
  const web = remote
    .replace(/^git@([^:]+):/u, "https://$1/")
    .replace(/\.git$/u, "");
  if (!/^https:\/\//u.test(web)) return null;
  return {
    repository: web,
    commit,
    uncommitted: (git("status", "--porcelain") ?? "") !== "",
  };
}

const list = (items) => (items.length ? items.join(", ") : "none");
const clip = (text, limit) =>
  text.length > limit ? `${text.slice(0, limit - 1)}…` : text;

/**
 * Builds, tests and packs a project, and returns the file to attach and the GitHub
 * submission form already filled in. With `open`, the form opens in the browser and the
 * file is shown in Finder, ready to drag in.
 */
export async function prepareSubmission({ directory, open = false }) {
  await buildProject(directory);
  const tested = await testProject(directory);
  const { manifest, files } = await readModuleProject(directory);
  const { root, pkg } = await projectMetadata(directory);
  // An error from the page kit's checks stops the submission before a file is written.
  const kit = await pageKitFindings(root, pkg, manifest);
  failOnPageKitErrors(kit, manifest.id);
  const warnings = [
    ...manifestWarnings(manifest),
    ...(await pageWarnings(root, pkg)),
    ...kit,
  ];
  const archive = createModulePackage(manifest, files);
  const { digest } = inspectModulePackage(archive);
  const name = `${manifest.id}-${manifest.version}`;
  const folder = path.join(root, "submission");
  await mkdir(folder, { recursive: true });
  const file = path.join(folder, `${name}.hubble-module`);
  if (await exists(file)) {
    const packed = inspectModulePackage(await readFile(file));
    if (packed.digest !== digest)
      throw new Error(
        `submission/${name}.hubble-module is an earlier build of version ${manifest.version}, and the module has changed since. Raise "version" in package.json so the two can be told apart, then submit again.`,
      );
  } else await writeFile(file, archive, { flag: "wx" });
  // GitHub takes a zip in an issue, not a .hubble-module file.
  const zip = `${file}.zip`;
  await rm(zip, { force: true });
  const zipped =
    spawnSync("zip", ["-q", "-j", zip, file], { encoding: "utf8" }).status === 0;

  const source = sourceOf(root);
  const host = manifest.host;
  const needs =
    "minimumVersion" in host
      ? `Hubble ${host.minimumVersion} or newer; features: ${list(host.requiredFeatures ?? [])}`
      : "see the manifest";
  const capabilities = [
    `${manifest.name ?? manifest.id} ${manifest.version} (${manifest.id})`,
    `Needs: ${needs}`,
    `Actions (${manifest.actions.length}): ${list(manifest.actions.map((item) => item.label))}`,
    `Feedback (${manifest.feedback.length}): ${list(manifest.feedback.map((item) => item.label))}`,
    `Pages: ${list((manifest.pages ?? []).map((page) => page.label))}`,
    "",
    "Equipment and what success confirms:",
    "(describe the device, firmware and what each action's result proves)",
  ].join("\n");
  const testing = [
    `Kit checks: build passed, ${tested.tests ?? "all"} test${tested.tests === 1 ? "" : "s"} passed, validate passed with ${warnings.length} warning${warnings.length === 1 ? "" : "s"}.`,
    ...warnings.map((item) => `- ${item.message}`),
    `Package digest: ${digest}`,
    `License: ${pkg?.license ?? "(say which license this is under)"}`,
    "",
    "Hardware tested, reload behaviour and saved ID compatibility:",
    "(fill in)",
  ].join("\n");
  const title = `Module submission: ${manifest.name ?? manifest.id} ${manifest.version}`;
  const url = `${SUBMISSION_FORM}&${new URLSearchParams({
    title,
    ...(source && !source.uncommitted
      ? { source: `${source.repository} at ${source.commit}` }
      : {}),
    capabilities: clip(capabilities, 2500),
    testing: clip(testing, 2500),
  }).toString()}`;

  let opened = false;
  if (open && process.platform === "darwin") {
    opened = spawnSync("open", [url]).status === 0;
    spawnSync("open", ["-R", zipped ? zip : file]);
  }
  const attach = zipped ? zip : file;
  return {
    status: "ready-to-submit",
    moduleId: manifest.id,
    version: manifest.version,
    digest,
    file,
    attach,
    zipped,
    warnings,
    source,
    title,
    url,
    opened,
    hint: [
      `${manifest.name ?? manifest.id} ${manifest.version} is checked and packed.`,
      warnings.length
        ? `${warnings.length} warning${warnings.length === 1 ? "" : "s"} will be seen in review:\n${warnings.map((item) => `- ${item.message}`).join("\n")}`
        : null,
      source?.uncommitted
        ? "The project has changes that are not committed, so the form is not given a commit. Commit and push first if you want the source reviewed."
        : null,
      opened
        ? `The submission form is open in your browser, filled in. Drag ${path.basename(attach)} from the Finder window into "Package for testing", finish the two descriptions and press Submit.`
        : `Open the filled-in form (run submit again with --open, or use the url in this result), drag in ${attach}${zipped ? "" : " after zipping it"}, finish the two descriptions and press Submit.`,
    ]
      .filter(Boolean)
      .join("\n"),
  };
}
