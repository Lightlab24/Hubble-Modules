import { expect, it } from "vitest";
import { validateModuleFields } from "@hubble/module-sdk";
import { multiLevelScopeLabel } from "../src/frontend/connection-view.js";
import { routerSettings } from "../src/manifest.js";

const field = (type: Parameters<typeof routerSettings>[0], id: string) =>
  routerSettings(type).find((item) => item.id === id);

it("says that an Ultrix size above the router's loads the whole router", () => {
  for (const [id, kind] of [
    ["sourceLimit", "sources"],
    ["destinationLimit", "destinations"],
  ] as const)
    expect(field("ross-ultrix-ogp", id)).toMatchObject({
      type: "number",
      default: 152,
      required: true,
      min: 1,
      max: 65536,
      description: `A number above what the router has loads all its ${kind}, virtual ones included`,
    });
  expect(field("ross-ultrix-ogp", "levels")).toMatchObject({
    default: 17,
    required: true,
  });
  const settings = routerSettings("ross-ultrix-ogp");
  // The largest size is a valid setting: it loads whatever the router has.
  expect(() =>
    validateModuleFields(settings, {
      simulated: false,
      host: "10.20.70.50",
      port: 5254,
      sourceLimit: 65536,
      destinationLimit: 65536,
      levels: 17,
      requestTimeoutMs: 1000,
      reconnectDelayMs: 2000,
    }),
  ).not.toThrow();
});

it("keeps a Quartz on set sizes with no note, because it does not report its own", () => {
  for (const id of ["sourceLimit", "destinationLimit"]) {
    expect(field("evertz-quartz", id)).toMatchObject({
      default: 32,
      required: true,
    });
    expect(field("evertz-quartz", id)).not.toHaveProperty("description");
  }
  expect(field("evertz-quartz", "levels")).toBeDefined();
});

it("keeps Videohub and KUMO wording and leaves them without a Levels setting", () => {
  for (const type of ["blackmagic-videohub", "aja-kumo"] as const) {
    expect(field(type, "sourceLimit")).toMatchObject({
      default: null,
      description: "Blank uses every detected input",
    });
    expect(field(type, "destinationLimit")).toMatchObject({
      default: null,
      description: "Blank uses every detected output",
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
