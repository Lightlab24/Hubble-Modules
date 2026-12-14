// The facts a problem report needs, as text a person pastes into a GitHub issue.
// It holds versions, the module's identity and requirements, and warnings: no settings,
// no paths beyond the project folder's name, and no address other than this computer's.
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { MODULE_HOST_FEATURE_CATALOG } from "@hubble/module-sdk";
import { manifestWarnings, pageWarnings } from "./lint-project.mjs";
import { pageKitFindings } from "./lint-page-kit.mjs";
import { exists, projectMetadata } from "./projects.mjs";

export const ISSUES_URL =
  "https://github.com/Lightlab24/Hubble-Modules/issues/new/choose";

async function json(file) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    return null;
  }
}

async function kitVersions() {
  const kit = await json(path.join(import.meta.dirname, "kit.json"));
  if (kit)
    return {
      kit: kit.version,
      sdk: kit.sdkVersion,
      tools: kit.toolsVersion,
      apiVersions: kit.apiVersions,
    };
  // A source checkout has no kit.json; the tools package sits one folder up.
  const tools = await json(path.join(import.meta.dirname, "../package.json"));
  const sdk = await json(
    path.join(import.meta.dirname, "../../module-sdk/package.json"),
  );
  return {
    kit: null,
    sdk: sdk?.version ?? null,
    tools: tools?.version ?? null,
    apiVersions: [1],
  };
}

async function describeProject(directory) {
  const { root, pkg } = await projectMetadata(directory);
  const manifest = await json(path.join(root, "dist/hubble-module.json"));
  const legacy = manifest ? null : await json(path.join(root, "hubble-module.json"));
  const used = manifest ?? legacy;
  const host = used?.host ?? null;
  return {
    folder: path.basename(root),
    moduleId: used?.id ?? pkg?.hubble?.id ?? null,
    name: used?.name ?? pkg?.hubble?.name ?? null,
    version: used?.version ?? pkg?.version ?? null,
    built: manifest !== null || legacy !== null,
    apiVersion: used?.apiVersion ?? null,
    minimumVersion: host && "minimumVersion" in host ? host.minimumVersion : null,
    requiredFeatures: host?.requiredFeatures ?? [],
    warnings: [
      ...(used && host ? manifestWarnings(used) : []),
      ...(await pageWarnings(root, pkg)),
      // A report never fails: each of the page kit's findings is listed with its level.
      ...(await pageKitFindings(root, pkg, used)),
    ],
  };
}

function describeHost(url) {
  const client = path.join(import.meta.dirname, "service-client.mjs");
  const result = spawnSync(
    process.execPath,
    [client, "--url", url, "describe"],
    { encoding: "utf8", timeout: 20_000, maxBuffer: 48 * 1024 * 1024 },
  );
  let parsed = null;
  try {
    parsed = JSON.parse(result.stdout || result.stderr);
  } catch {
    /* reported below */
  }
  const host = parsed?.state?.host;
  if (result.status !== 0 || !host)
    return {
      reachable: false,
      message:
        parsed?.message ??
        result.error?.message ??
        "It did not answer as a Hubble module service",
    };
  return {
    reachable: true,
    product: parsed.state.product ?? null,
    version: host.version,
    apiVersions: host.apiVersions,
    features: host.features,
  };
}

const local = (url) => {
  try {
    return ["127.0.0.1", "localhost", "[::1]"].includes(new URL(url).hostname);
  } catch {
    return false;
  }
};

export async function buildReport({ directory, url } = {}) {
  const versions = await kitVersions();
  const project =
    directory && (await exists(directory))
      ? await describeProject(directory)
      : null;
  const host = url ? describeHost(url) : null;
  const known = new Set(MODULE_HOST_FEATURE_CATALOG.map((item) => item.id));
  const data = {
    status: "reported",
    kit: versions,
    node: process.version,
    platform: `${os.type()} ${os.release()} (${process.platform} ${process.arch})`,
    project,
    projectMissing: Boolean(directory) && project === null,
    host: host && {
      ...host,
      address: local(url) ? url : "another computer",
      missingFeatures:
        host.reachable && project
          ? project.requiredFeatures.filter(
              (id) => !host.features.includes(id),
            )
          : [],
      unknownToKit: host.reachable
        ? host.features.filter((id) => !known.has(id))
        : [],
    },
    issues: ISSUES_URL,
  };
  return { ...data, text: reportText(data) };
}

function reportText(data) {
  const { kit, project, host } = data;
  const lines = [
    "Hubble module developer kit report",
    [
      kit.kit ? `Kit ${kit.kit}` : "Source checkout, not a packed kit",
      `SDK ${kit.sdk ?? "unknown"}`,
      `tools ${kit.tools ?? "unknown"}`,
      `module API ${(kit.apiVersions ?? []).join(", ") || "unknown"}`,
    ].join(" · "),
    `Node ${data.node} · ${data.platform}`,
    "",
  ];
  if (data.projectMissing) lines.push("Project: no folder at the path given", "");
  if (project) {
    lines.push(
      `Module: ${project.moduleId ?? "unknown"} ${project.version ?? ""}`.trimEnd() +
        ` (folder "${project.folder}")`,
      `Built: ${project.built ? "yes" : "no, run build first for the full report"}`,
    );
    if (project.built) {
      lines.push(
        project.minimumVersion
          ? `Needs Hubble ${project.minimumVersion} or newer, module API ${project.apiVersion}`
          : `Module API ${project.apiVersion}`,
        `Required features (${project.requiredFeatures.length}): ${project.requiredFeatures.join(", ") || "none"}`,
      );
    }
    lines.push(
      `Warnings (${project.warnings.length})${project.warnings.length ? ":" : ": none"}`,
      ...project.warnings.map((item) => `- ${item.message}`),
      "",
    );
  }
  if (host) {
    if (!host.reachable)
      lines.push(`Hubble at ${host.address}: no answer. ${host.message}`, "");
    else {
      lines.push(
        `Hubble at ${host.address}: ${host.product ?? "hubble"} ${host.version}, module API ${host.apiVersions.join(", ")}, ${host.features.length} features`,
      );
      if (project)
        lines.push(
          `Required features that Hubble lacks: ${host.missingFeatures.join(", ") || "none"}`,
        );
      if (host.unknownToKit.length)
        lines.push(
          `Features that Hubble has and this kit does not know (the kit is older): ${host.unknownToKit.join(", ")}`,
        );
      lines.push("");
    }
  }
  lines.push(`Report a problem: ${data.issues}`);
  return lines.join("\n");
}
