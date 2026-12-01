import catalog from "../helpers/catalog.json" with { type: "json" };
/** Node layers in the order Resolve processes them. Auto finds the layer that holds the node. */
export const levels = {
  auto: "Auto",
  pre: "Group pre-clip",
  clip: "Clip",
  post: "Group post-clip",
  timeline: "Timeline",
};
export const kinds = {
  switch: "Switch node",
  lut: "Apply LUT to node",
  addLut: "Add node with LUT",
  stillNode: "Copy still to one node",
  replace: "Replace graph from still",
  group: "Assign clips to group",
  settings: "Change settings",
  // Steps saved before Change settings. They still run, and open as Change settings.
  resolution: "Change resolution",
  colorSpaces: "Set color space and gamma",
  color: "Change color setting",
  inherit: "Use project settings on timeline",
};
/**
 * The steps Add step offers, by group: only steps that run through Resolve's API. Add node with LUT and
 * Copy still to one node are not offered, because each has to drive Resolve's Color page on screen (the
 * API cannot add or label a node, or copy one node out of a still). A macro saved with either step
 * still opens, edits and runs.
 */
export const stepMenu: { group: string; kinds: (keyof typeof kinds)[] }[] = [
  { group: "Nodes", kinds: ["switch", "lut"] },
  { group: "Stills", kinds: ["replace"] },
  { group: "Clips", kinds: ["group"] },
  { group: "Timeline and project", kinds: ["settings"] },
];
/** A node that doesn't exist yet, or a whole graph, can't be looked up, so these need a layer. */
export const needsLayer = (kind: string) => kind === "addLut" || kind === "replace";
export type Extra = { key: string; value: string };
export const settingGroups: { group: string; test: (key: string) => boolean }[] = [
  { group: "Color management", test: (k) => /^(isAutoColorManage|rcmPresetMode|separateColorSpaceAndGamma|colorSpaceInput|colorSpaceInputGamma|colorSpaceTimeline|colorSpaceTimelineGamma|colorSpaceOutput|colorSpaceOutputGamma|useCATransform|useColorSpaceAwareGradingTools)$/.test(k) },
  { group: "Tone and gamut mapping", test: (k) => /DRT|ToneMapping|GamutMapping|ToneLuminance|GamutSaturation|GamutLimit/.test(k) },
  { group: "HDR", test: (k) => /Luminance|graphicsWhite|use203|hdrMastering/.test(k) },
  { group: "ACES", test: (k) => /aces/i.test(k) },
  { group: "Other", test: () => true },
];
export const settingGroup = (key: string) => settingGroups.find((g) => g.test(key))!.group;
export const colorSettings: Record<
  string,
  { label: string; scopes: string[]; values: string[]; modes?: string[] }
> = catalog.settings;
/** Whether Resolve takes this setting under this color science. Measured on Resolve 21.1.1; an unknown science blocks nothing. */
export const settingAllowed = (key: string, science: string) => {
  const modes = colorSettings[key]?.modes;
  return !modes || !colorSettings.colorScienceMode.values.includes(science) || modes.includes(science);
};
/** The settings in this step that Resolve won't take under this color science, by label. */
export function blockedSettings(step: Step, science: string): string[] {
  if (step.kind !== "settings" || step.inherit) return [];
  const keys = [
    ...colorSlots.filter((slot) => step[slot + "Profile"]).map((slot) => (slot === "timeline" ? "colorSpaceTimeline" : "colorSpaceOutput")),
    ...(step.extras as Extra[]).map((e) => e.key),
  ];
  return keys.filter((key) => !settingAllowed(key, science)).map((key) => colorSettings[key].label);
}
export const colorProfiles: Record<string, string[]> = catalog.colorProfiles;
export const colorSlots = ["timeline", "output"] as const;
export type ColorSlot = (typeof colorSlots)[number];
export const colorLabels = {
  timeline: "Timeline color space and gamma",
  output: "Output color space and gamma",
};
export function profileLabel(s: Step, slot: ColorSlot) {
  const value = String(s[slot + "Profile"] || "");
  if (value === "custom")
    return (
      [s[slot + "Gamut"], s[slot + "Gamma"]].filter(Boolean).join(" / ") ||
      "Custom"
    );
  if (value === "P3-D65" || value === "P3-DCI") return value + " / Gamma 2.6";
  return value === "DaVinci WG/Intermediate"
    ? "DaVinci Wide Gamut / Intermediate"
    : value;
}
export const resolutions: Record<string, string> = catalog.resolutions;
export type Step = Record<string, any> & {
  kind: keyof typeof kinds;
};
export type Macro = { id: string; name: string; steps: Step[] };
export const object = (value: unknown): Record<string, any> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, any>)
    : {};

export function defaults(kind: keyof typeof kinds): Step {
  const graph = { level: needsLayer(kind) ? "clip" : "auto", group: "", layer: 1, node: "", index: 0 };
  const still = { family: "", album: "", still: "", keyframes: 0 };
  switch (kind) {
    case "switch":
      return { kind, ...graph, mode: "toggle" };
    case "lut":
      // removeLut takes the LUT off the node; nodeOn also switches the node on.
      return { kind, ...graph, lut: "", removeLut: false, nodeOn: false };
    case "addLut":
      return { kind, ...graph, lut: "", uiMode: "auto" };
    case "stillNode":
      return { kind, ...graph, ...still, sourceNode: "01", uiMode: "auto" };
    case "replace":
      return { kind, ...graph, ...still };
    case "group":
      return {
        kind,
        group: "",
        clips: "current",
        create: false,
        clipName: "",
        track: 1,
      };
    case "settings":
      return {
        kind,
        scope: "timeline",
        timelineName: "",
        inherit: false,
        width: 0,
        height: 0,
        science: "",
        timelineProfile: "",
        outputProfile: "",
        extras: [],
      };
    case "resolution":
      return {
        kind,
        scope: "timeline",
        timelineName: "",
        width: 1920,
        height: 1080,
      };
    case "colorSpaces":
      return {
        kind,
        scope: "timeline",
        timelineName: "",
        timelineProfile: "",
        outputProfile: "",
      };
    case "color":
      return {
        kind,
        scope: "timeline",
        timelineName: "",
        key: "colorSpaceOutput",
        value: "Rec.709",
      };
    case "inherit":
      return { kind, scope: "timeline", timelineName: "" };
  }
}
// A macro is saved as it is edited, so a saved step may still be missing its node or LUT.
// Saving checks shapes only; a run checks that every step is complete.
let complete = true;
function validString(
  value: unknown,
  label: string,
  optional = false,
  max = 512,
): string {
  if (!complete) optional = true;
  if (
    typeof value !== "string" ||
    (!optional && !value.trim()) ||
    value.length > max ||
    /[\x00-\x1f]/.test(value)
  )
    throw new Error("Enter a valid " + label + ".");
  return value.trim();
}
function choice(value: unknown, values: string[], label: string) {
  if (typeof value !== "string" || !values.includes(value))
    throw new Error("Choose a valid " + label + ".");
}
export function validateStep(raw: unknown): Step {
  const input = object(raw);
  if (!Object.hasOwn(kinds, input.kind)) throw new Error("Unknown step type.");
  if (input.kind === "settings") return validateSettings(input);
  const step = defaults(input.kind as keyof typeof kinds);
  for (const field of Object.keys(step)) {
    if (field === "kind") continue;
    const type = typeof step[field],
      val = input[field] ?? step[field];
    if (type === "number") {
      if (
        !Number.isSafeInteger(val) ||
        val < (["index", "keyframes"].includes(field) ? 0 : 1) ||
        val > 65535
      )
        throw new Error("Enter a valid " + field + ".");
    } else if (type === "boolean") {
      if (typeof val !== "boolean") throw new Error("Invalid " + field + ".");
    } else {
      const optional =
        [
          "album",
          "family",
          "group",
          "clipName",
          "timelineName",
          "timelineProfile",
          "outputProfile",
        ].includes(field) ||
        (step.kind === "replace" && field === "node") ||
        (step.kind === "lut" && field === "lut" && input.removeLut === true);
      step[field] = validString(
        val,
        field,
        optional,
        field === "lut" ? 2048 : 512,
      );
      continue;
    }
    step[field] = val;
  }
  if (step.kind === "lut" && step.removeLut) step.lut = "";
  if ("level" in step)
    choice(
      step.level,
      Object.keys(levels).filter((l) => l !== "auto" || !needsLayer(step.kind)),
      "node layer",
    );
  if ("mode" in step) choice(step.mode, ["toggle", "on", "off"], "switch mode");
  if ("scope" in step)
    choice(
      step.scope,
      step.kind === "inherit" ? ["timeline"] : ["timeline", "project"],
      "scope",
    );
  if ("family" in step)
    choice(step.family, ["", "Gallery", "PowerGrade"], "album type");
  if ("uiMode" in step)
    choice(step.uiMode, ["auto", "guided"], "Color page operation");
  if ("keyframes" in step && Number(step.keyframes) > 2)
    throw new Error("Choose a keyframe mode.");
  if (step.kind === "colorSpaces") {
    if (complete && !colorSlots.some((slot) => step[slot + "Profile"]))
      throw new Error("Choose a timeline or output color space and gamma.");
    for (const slot of colorSlots) {
      if (step[slot + "Profile"] === "custom") {
        step[slot + "Gamut"] = validString(
          input[slot + "Gamut"],
          slot + " color space",
        );
        step[slot + "Gamma"] = validString(
          input[slot + "Gamma"],
          slot + " gamma",
        );
      }
    }
  }
  if (
    step.kind === "color" &&
    !colorSettings[String(step.key)]?.scopes.includes(String(step.scope))
  )
    throw new Error(
      "This color setting is unavailable for the selected scope.",
    );
  if (step.kind === "group") {
    validString(step.group, "group name");
    choice(
      step.clips,
      ["current", "selected", "name", "track"],
      "clip selection",
    );
    if (step.clips === "name") validString(step.clipName, "clip name");
  }
  return step;
}
function validateSettings(input: Record<string, any>): Step {
  const step = defaults("settings");
  choice(input.scope, ["timeline", "project"], "scope");
  step.scope = input.scope;
  step.timelineName =
    step.scope === "timeline" ? validString(input.timelineName ?? "", "timeline name", true) : "";
  if (input.inherit === true) {
    if (step.scope !== "timeline")
      throw new Error("Only a timeline can go back to project settings.");
    step.inherit = true;
    return step;
  }
  for (const side of ["width", "height"]) {
    const n = input[side] ?? 0;
    if (!Number.isSafeInteger(n) || n < 0 || n > 65535)
      throw new Error("Enter a valid " + side + ".");
    step[side] = n;
  }
  if (!step.width !== !step.height)
    throw new Error("Enter both a width and a height.");
  step.science = validString(input.science ?? "", "color science", true);
  if (step.science) choice(step.science, colorSettings.colorScienceMode.values, "color science");
  for (const slot of colorSlots) {
    const value = validString(input[slot + "Profile"] ?? "", slot + " color space", true);
    step[slot + "Profile"] = value;
    if (value === "custom") {
      step[slot + "Gamut"] = validString(input[slot + "Gamut"], slot + " color space");
      step[slot + "Gamma"] = validString(input[slot + "Gamma"], slot + " gamma");
    }
  }
  if (!Array.isArray(input.extras ?? []) || (input.extras ?? []).length > 40)
    throw new Error("Invalid settings list.");
  const seen = new Set<string>();
  step.extras = (input.extras ?? []).map((raw: unknown) => {
    const extra = object(raw);
    const spec = colorSettings[String(extra.key)];
    if (!spec || !spec.scopes.includes(step.scope) || seen.has(extra.key) || extra.key === "colorScienceMode")
      throw new Error("This setting is unavailable for the selected scope.");
    seen.add(extra.key);
    return { key: extra.key, value: validString(extra.value, spec.label) };
  });
  if (complete && !step.width && !step.science && !step.timelineProfile && !step.outputProfile && !step.extras.length)
    throw new Error("Choose at least one setting to change.");
  // The step's own color science is written first, so it decides what the rest may set.
  const blocked = complete && step.science ? blockedSettings(step, step.science) : [];
  if (blocked.length)
    throw new Error(blocked[0] + " can’t be set with " + (scienceNames[step.science] ?? step.science) + " color science.");
  return step;
}
/** A step saved as one of the four older settings steps, as the Change settings step that does the same. */
export function toSettings(old: Step): Step {
  if (!["resolution", "colorSpaces", "color", "inherit"].includes(old.kind)) return old;
  const step: Step = { ...defaults("settings"), scope: old.scope, timelineName: old.scope === "timeline" ? old.timelineName || "" : "" };
  if (old.kind === "inherit") step.inherit = true;
  else if (old.kind === "resolution") Object.assign(step, { width: old.width, height: old.height });
  else if (old.kind === "colorSpaces") {
    for (const key of Object.keys(old))
      if (/^(timeline|output)(Profile|Gamut|Gamma)$/.test(key)) step[key] = old[key];
  } else if (old.key === "colorScienceMode" && colorSettings.colorScienceMode.values.includes(old.value)) step.science = old.value;
  else step.extras = [{ key: old.key, value: old.value }];
  return step;
}
const fieldNames: Record<string, string> = { node: "node", lut: "LUT", still: "still", sourceNode: "source node", "group name": "group", "clip name": "clip name" };
/** `ready` also requires every step to be complete, as a run does. */
export function validateMacro(raw: unknown, ready = false): Macro {
  complete = ready;
  try {
    return checkMacro(raw);
  } finally {
    complete = true;
  }
}
/** Why this step can't run yet, or "" when it can. */
export function stepProblem(step: Step): string {
  try {
    complete = true;
    validateStep(step);
    return "";
  } catch (e) {
    return plain((e as Error).message);
  }
}
function plain(text: string) {
  const field = /^Enter a valid (.+)\.$/.exec(text)?.[1];
  return field ? "Choose a " + (fieldNames[field] ?? field) : text.replace(/\.$/, "");
}
function checkMacro(raw: unknown): Macro {
  const m = object(raw);
  const ready = complete;
  complete = true;
  const id = validString(m.id, "macro ID", false, 80);
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error("Invalid macro ID.");
  const name = validString(m.name, "macro name", false, 100);
  complete = ready;
  if (ready && Array.isArray(m.steps) && !m.steps.length) throw new Error("Add a step first.");
  if (!Array.isArray(m.steps) || m.steps.length > 64)
    throw new Error("A macro holds up to 64 steps.");
  return {
    id,
    name,
    steps: m.steps.map((s: unknown, i: number) => {
      try {
        return validateStep(s);
      } catch (e) {
        throw new Error("Step " + (i + 1) + " · " + plain((e as Error).message) + ".");
      }
    }),
  };
}
export function editMacros(macros: Macro[], proposed: unknown) {
  const macro = validateMacro(proposed);
  if (
    macros.some(
      (m) =>
        m.id !== macro.id && m.name.toLowerCase() === macro.name.toLowerCase(),
    )
  )
    throw new Error("A macro already uses this name.");
  if (macros.some((m) => m.id === macro.id))
    return macros.map((m) => (m.id === macro.id ? macro : m));
  return [...macros, macro];
}
export const scienceNames: Record<string, string> = {
  davinciYRGB: "DaVinci YRGB",
  davinciYRGBColorManagedv2: "DaVinci YRGB Color Managed",
  davinciYRGBColorManaged: "DaVinci YRGB Color Managed (legacy)",
  acescct: "ACEScct",
  acescc: "ACEScc",
};
export const resolutionName = (w: number, h: number) =>
  (resolutions[w + "×" + h] ? resolutions[w + "×" + h] + " " : "") + w + " × " + h;
export const settingValueLabel = (key: string, value: string) => {
  const values = colorSettings[key]?.values ?? [];
  return values.length === 2 && values.includes("0") && values.includes("1")
    ? value === "1" ? "On" : "Off"
    : value;
};
/** What a node layer is called. `names` are the clip's layer names when Resolve's Color page gave them. */
export function layerLabel(s: Step, names: readonly string[] = []) {
  if (s.level === "clip") return "Clip · " + (names[Number(s.layer) - 1] || "Layer " + s.layer);
  if ((s.level === "pre" || s.level === "post") && s.group)
    return levels[s.level as "pre"] + " · " + s.group;
  return levels[s.level as keyof typeof levels];
}
export function describeStep(s: Step, names: readonly string[] = []): string {
  s = toSettings(s);
  if (s.kind === "settings") {
    const scope = s.scope === "timeline" ? (s.timelineName ? "Timeline " + s.timelineName : "Active timeline") : "Project";
    if (s.inherit) return scope + " · Back to project settings";
    const parts = [
      s.width ? resolutionName(s.width, s.height) : "",
      s.science ? scienceNames[s.science] ?? s.science : "",
      ...colorSlots.filter((slot) => s[slot + "Profile"]).map((slot) => (slot === "timeline" ? "Timeline " : "Output ") + profileLabel(s, slot)),
      ...(s.extras as Extra[]).map((e) => (colorSettings[e.key]?.label || e.key) + " " + settingValueLabel(e.key, e.value)),
    ].filter(Boolean);
    return [scope, ...(parts.length ? parts : ["Nothing chosen yet"])].join(" · ");
  }
  if (s.kind === "group") {
    const clips: Record<string, string> = { current: "Playhead clip", selected: "Selected clips", name: "Clips named " + (s.clipName || "…"), track: "Video track " + s.track };
    return clips[s.clips] + " → " + (s.group || "Choose a group");
  }
  const where = s.level === "auto" ? "" : layerLabel(s, names);
  const node = s.node || (s.kind === "replace" ? "" : "Choose a node");
  const detail =
    s.kind === "switch"
      ? { on: "On", off: "Off", toggle: "Toggle" }[s.mode as "on"]
      : s.kind === "replace" || s.kind === "stillNode"
        ? s.still || "Choose a still"
        : s.removeLut
          ? "No LUT"
          : String(s.lut).split("/").pop() || "Choose a LUT";
  return [node, detail, s.kind === "lut" && s.nodeOn ? "Node on" : "", where].filter(Boolean).join(" · ");
}
