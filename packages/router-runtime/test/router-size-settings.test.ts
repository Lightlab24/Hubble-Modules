import { expect, it } from "vitest";
import { validateModuleFields } from "@hubble/module-sdk";
import { multiLevelScopeLabel } from "../src/frontend/connection-view.js";
import { routerSettings, withRouterInterface } from "../src/manifest.js";

const field = (type: Parameters<typeof routerSettings>[0], id: string) =>
  routerSettings(type).find((item) => item.id === id);

it("draws an Ultrix's whole-router size as an empty box reading Max", () => {
  for (const [id, kind] of [
    ["sourceLimit", "source"],
    ["destinationLimit", "destination"],
  ] as const)
    expect(field("ross-ultrix-ogp", id)).toEqual({
      id,
      label: kind === "source" ? "Sources to load" : "Destinations to load",
      type: "number",
      default: 65536,
      required: true,
      integer: true,
      min: 1,
      max: 65536,
      description: `Blank uses every ${kind} the router has, virtual ones included`,
      blank: { value: 65536, label: "Max" },
    });
  expect(field("ross-ultrix-ogp", "levels")).toMatchObject({
    default: 17,
    required: true,
  });
  const settings = routerSettings("ross-ultrix-ogp");
  const saved = {
    simulated: false,
    host: "10.20.70.50",
    port: 5254,
    levels: 17,
    requestTimeoutMs: 1000,
    reconnectDelayMs: 2000,
  };
  // Max, and a connection saved with the old 152 or any smaller size, are all valid.
  for (const size of [65536, 152, 1])
    expect(() =>
      validateModuleFields(settings, {
        ...saved,
        sourceLimit: size,
        destinationLimit: size,
      }),
    ).not.toThrow();
});

it("needs a Hubble that draws the empty box, except for a Quartz", () => {
  const features = (type: Parameters<typeof routerSettings>[0]) => {
    const manifest = withRouterInterface(type, {
      formatVersion: 1,
      apiVersion: 1,
      host: { minimumVersion: "2.0.0", requiredFeatures: [] },
      configVersion: 1,
      capabilities: [],
      settings: [],
      actions: [],
      feedback: [],
    } as never);
    return "requiredFeatures" in manifest.host
      ? (manifest.host.requiredFeatures ?? [])
      : [];
  };
  for (const type of [
    "ross-ultrix-ogp",
    "blackmagic-videohub",
    "aja-kumo",
  ] as const)
    expect(features(type)).toContain("module-number-blank-v1");
  expect(features("evertz-quartz")).not.toContain("module-number-blank-v1");
});

it("keeps a Quartz on set sizes with no note, because it does not report its own", () => {
  for (const id of ["sourceLimit", "destinationLimit"]) {
    expect(field("evertz-quartz", id)).toMatchObject({
      default: 32,
      required: true,
    });
    expect(field("evertz-quartz", id)).not.toHaveProperty("description");
    expect(field("evertz-quartz", id)).not.toHaveProperty("blank");
  }
  expect(field("evertz-quartz", "levels")).toBeDefined();
});

it("reads Max in an empty Videohub or KUMO size, which is still saved as no size", () => {
  for (const type of ["blackmagic-videohub", "aja-kumo"] as const) {
    expect(field(type, "sourceLimit")).toMatchObject({
      default: null,
      required: false,
      description: "Blank uses every detected input",
      blank: { label: "Max" },
    });
    expect(field(type, "destinationLimit")).toMatchObject({
      default: null,
      required: false,
      description: "Blank uses every detected output",
      blank: { label: "Max" },
    });
    expect(field(type, "levels")).toBeUndefined();
  }
});

it("shows on the Router page what is loaded, and the router's total when a size holds some back", () => {
  expect(multiLevelScopeLabel("Sources", 2998, 2998)).toBe("Sources 1–2998");
  expect(multiLevelScopeLabel("Sources", 152, 2998)).toBe(
    "Sources 1–152 of 2998",
  );
  expect(multiLevelScopeLabel("Destinations", 487, 487)).toBe(
    "Destinations 1–487",
  );
  // A Quartz does not report a size, so only its setting shows.
  expect(multiLevelScopeLabel("Destinations", 32, null)).toBe(
    "Destinations 1–32",
  );
  expect(multiLevelScopeLabel("Sources", null, null)).toBe("Sources detecting");
});
