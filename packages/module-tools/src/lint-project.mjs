// Warnings: things that build and load, but should change. They never fail a command.
// The page kit's checks, which can, are in lint-page-kit.mjs.
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import {
  compareModuleVersions,
  moduleHostFeature,
  unknownModuleHostFeatures,
} from "@hubble/module-sdk";
import { exists } from "./projects.mjs";

/** Features dated at or before this release have no exact first version on record. */
const EARLIEST_DATED_RELEASE = "2.0.15";

export function manifestWarnings(manifest) {
  const warnings = [];
  if (!("minimumVersion" in manifest.host)) return warnings;
  const required = manifest.host.requiredFeatures ?? [];
  for (const id of unknownModuleHostFeatures(required))
    warnings.push({
      code: "unknown-host-feature",
      message: `host.requiredFeatures names "${id}", which this kit does not know. No Hubble advertises it, so the module would be refused everywhere. Check the spelling against skills/hubble-module-author/references/host-features.md.`,
    });
  const newer = required
    .map((id) => moduleHostFeature(id))
    .filter(
      (item) =>
        item &&
        compareModuleVersions(item.since, EARLIEST_DATED_RELEASE) > 0 &&
        compareModuleVersions(manifest.host.minimumVersion, item.since) < 0,
    )
    .sort((a, b) => compareModuleVersions(b.since, a.since));
  if (newer.length > 0)
    warnings.push({
      code: "minimum-version-too-low",
      message: `host.minimumVersion is ${manifest.host.minimumVersion}, but ${newer
        .map((item) => `${item.id} first shipped in Hubble ${item.since}`)
        .join(
          ", ",
        )}. Hubble checks features as well, so the module is still refused where it cannot run. Set minimumVersion to ${newer[0].since} so the requirement reads true.`,
    });
  return warnings;
}

async function sourceFiles(directory) {
  if (!(await exists(directory))) return [];
  const found = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) found.push(...(await sourceFiles(file)));
    else if (/\.(?:[cm]?[jt]sx?|css|html)$/u.test(entry.name)) found.push(file);
  }
  return found.sort();
}

// What a module page must not draw itself, and what Hubble supplies instead.
const handDrawn = [
  {
    code: "page-native-dialog",
    pattern: /\b(?:window\.)?alert\s*\(|\bwindow\.(?:confirm|prompt)\s*\(/u,
    // A file that declares its own `alert` calls that one, so only window.alert is the browser's.
    shadowed: {
      declared: /\b(?:function|const|let|var)\s+alert\b/u,
      pattern: /\bwindow\.(?:alert|confirm|prompt)\s*\(/u,
    },
    message:
      "calls a browser dialog, which a module page cannot open. Use showToast or confirm from @hubble/module-sdk/controls.",
  },
  {
    code: "page-form",
    pattern: /<form[\s>]/iu,
    message:
      "has a <form>. A module page cannot submit one, so the handler never runs. Put the handler on the button.",
  },
  {
    code: "page-own-slider",
    pattern: /type\s*=\s*["']range["']/iu,
    message:
      'draws a range input. Use mountSlider from @hubble/module-sdk/slider-controls, or a "slider" option on a number field.',
  },
  {
    code: "page-own-switch",
    pattern: /role\s*=\s*["']switch["']/iu,
    message:
      'draws its own switch. Use mountSwitch from @hubble/module-sdk/controls, or a "switch" option on a boolean field.',
  },
];
const themeLink = "/api/module-controls/theme-v1.css";

/** Checks a project's page sources against what Hubble supplies. Reads text only. */
export async function pageWarnings(root, pkg) {
  const frontend = Object.keys(pkg?.hubble?.frontend ?? {});
  const pages = (pkg?.hubble?.assets ?? []).filter((file) =>
    /\.html$/iu.test(file),
  );
  if (frontend.length === 0 && pages.length === 0) return [];
  const warnings = [];
  const relative = (file) => path.relative(root, file).split(path.sep).join("/");
  for (const page of pages) {
    const file = path.join(root, page);
    if (!(await exists(file))) continue;
    if (!(await readFile(file, "utf8")).includes(themeLink))
      warnings.push({
        code: "page-no-theme",
        file: page,
        message: `${page} does not link Hubble's stylesheet, so the page cannot take Hubble's colours, sizes and dropdowns by name. Add <link rel="stylesheet" href="${themeLink}"> before the page's own stylesheet. See skills/hubble-module-author/references/theme.md.`,
      });
  }
  for (const file of [
    ...(await sourceFiles(path.join(root, "src"))),
    ...(await sourceFiles(path.join(root, "ui"))),
  ]) {
    const text = await readFile(file, "utf8");
    const name = relative(file);
    if (file.endsWith(".css")) {
      const own = (
        text
          .replace(/var\(\s*--hubble-[a-z0-9-]+\s*,[^)]*\)/giu, "")
          .match(/#[0-9a-f]{3,8}\b/giu) ?? []
      ).length;
      if (own > 0 && !text.includes("--hubble-"))
        warnings.push({
          code: "page-own-colours",
          file: name,
          message: `${name} sets ${own} colour${own === 1 ? "" : "s"} of its own and uses none of Hubble's names, so the page will not follow Hubble's look. Write each as var(--hubble-…, fallback). See skills/hubble-module-author/references/theme.md.`,
        });
      continue;
    }
    const lines = text.split("\n");
    for (const rule of handDrawn) {
      const pattern = rule.shadowed?.declared.test(text) ? rule.shadowed.pattern : rule.pattern;
      const line = lines.findIndex((item) => pattern.test(item));
      if (line >= 0)
        warnings.push({
          code: rule.code,
          file: name,
          line: line + 1,
          message: `${name}:${line + 1} ${rule.message}`,
        });
    }
  }
  return warnings;
}
