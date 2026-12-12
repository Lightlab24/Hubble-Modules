import { expect, it } from "vitest";
import { moduleFieldDefault, validateModuleFields } from "@hubble/module-sdk";
import {
  addressOf,
  changeSummary,
  checkWithModuleRules,
  connectionModel,
  draftFrom,
  stage,
  type RouterType,
} from "../src/frontend/connection-settings.js";
import { routerLabels } from "../src/matrix.js";
import { ROUTER_NAMES, routerSettings } from "../src/router-settings.js";
import { withRouterInterface } from "../src/manifest.js";

const TYPES: RouterType[] = [
  "aja-kumo",
  "blackmagic-videohub",
  "evertz-quartz",
  "ross-ultrix-ogp",
];
const saved = (type: RouterType, values: Record<string, unknown> = {}) =>
  ({
    ...Object.fromEntries(
      routerSettings(type).map((field) => [
        field.id,
        moduleFieldDefault(field),
      ]),
    ),
    simulated: true,
    ...values,
  }) as Record<string, string | number | boolean | null>;

it("names each router as the Matrix does", () => {
  expect(ROUTER_NAMES).toEqual(routerLabels);
});

it("declares every setting but the KUMO password on the Router page, and keeps them in Module Connections", () => {
  for (const type of TYPES) {
    const manifest = withRouterInterface(type, {
      host: { minimumVersion: "2.4.0-beta.14", requiredFeatures: [] },
      capabilities: [],
      actions: [],
      feedback: [],
    } as never);
    const section = manifest.pages?.[0]?.sections[0] as {
      settings?: string[];
      settingsInConnections?: boolean;
      restart?: string;
    };
    expect(section.settingsInConnections).toBe(true);
    // Save and reconnect keeps the page open while the module restarts.
    expect(section.restart).toBe("keep-open");
    expect(section.settings).toEqual(
      routerSettings(type)
        .filter((field) => field.id !== "password")
        .map(({ id }) => id),
    );
    expect(section.settings).not.toContain("password");
    expect(
      "requiredFeatures" in manifest.host ? manifest.host.requiredFeatures : [],
    ).toEqual(
      expect.arrayContaining([
        "module-frontend-settings-v1",
        "module-frontend-connection-settings-v1",
        "module-frontend-restart-v1",
      ]),
    );
    const model = connectionModel(type);
    expect(model.hasPassword).toBe(type === "aja-kumo");
  }
});

it("stages nothing until a box differs, and hides the address while on the simulator", () => {
  const model = connectionModel("ross-ultrix-ogp");
  const values = saved("ross-ultrix-ogp");
  const clean = stage(model, values, {});
  expect(clean.changes).toEqual({});
  expect(clean.errors).toEqual({});
  expect(clean.visible.has("host")).toBe(false);
  // Typing what is saved stages nothing either.
  expect(stage(model, values, { levels: "17" }).changes).toEqual({});
  expect(stage(model, values, { levels: "24" }).changes).toEqual({
    levels: 24,
  });
});

it("switching to the router is staged, and needs the host filled before it can be saved", () => {
  const model = connectionModel("ross-ultrix-ogp");
  const values = saved("ross-ultrix-ogp");
  const switched = stage(model, values, { simulated: false });
  expect(switched.changes).toEqual({ simulated: false });
  expect(switched.errors).toEqual({
    host: "Enter the router hostname or IP address",
  });
  const filled = stage(model, values, {
    simulated: false,
    host: " 10.0.40.22 ",
  });
  expect(filled.errors).toEqual({});
  expect(filled.changes).toEqual({ simulated: false, host: "10.0.40.22" });
  expect(changeSummary(model, filled.changes, values)).toBe(
    "Router at 10.0.40.22:5254",
  );
  expect(() =>
    checkWithModuleRules(model, values, filled.changes),
  ).not.toThrow();
});

it("says why a number is refused, with the setting's own range", () => {
  const model = connectionModel("ross-ultrix-ogp");
  const values = saved("ross-ultrix-ogp", {
    simulated: false,
    host: "10.0.40.22",
  });
  expect(stage(model, values, { port: "99999" }).errors).toEqual({
    port: "Enter a whole number from 1 to 65535",
  });
  expect(stage(model, values, { port: "52.5" }).errors).toEqual({
    port: "Enter a whole number from 1 to 65535",
  });
  expect(stage(model, values, { requestTimeoutMs: "abc" }).errors).toEqual({
    requestTimeoutMs: "Enter a whole number from 100 to 10000",
  });
  // A Quartz says nothing of its size, so an empty box is refused; an Ultrix reads Max.
  const quartz = connectionModel("evertz-quartz");
  expect(
    stage(quartz, saved("evertz-quartz"), { sourceLimit: "" }).errors,
  ).toEqual({ sourceLimit: "Enter a whole number from 1 to 65536" });
  expect(
    stage(model, { ...values, sourceLimit: 40 }, { sourceLimit: "" }).changes,
  ).toEqual({ sourceLimit: 65536 });
});

it("an empty size on KUMO and Videohub saves as no size, and reads Max", () => {
  for (const type of ["aja-kumo", "blackmagic-videohub"] as const) {
    const model = connectionModel(type);
    const values = saved(type, { sourceLimit: 40 });
    const staged = stage(model, values, { sourceLimit: "" });
    expect(staged.changes).toEqual({ sourceLimit: null });
    expect(changeSummary(model, staged.changes)).toBe("Sources to load → Max");
    expect(draftFrom(model, { ...values, sourceLimit: null }).sourceLimit).toBe(
      "",
    );
  }
});

it("every staged set the page lets through is one the module's own rules accept", () => {
  for (const type of TYPES) {
    const model = connectionModel(type);
    const values = saved(type);
    const staged = stage(model, values, {
      simulated: false,
      host: "router.local",
      port: "1234",
      requestTimeoutMs: "2500",
      reconnectDelayMs: "4000",
      ...(type === "evertz-quartz"
        ? { levelSystem: "magnum", levels: "26", refreshIntervalSeconds: "30" }
        : {}),
    });
    expect(staged.errors).toEqual({});
    validateModuleFields(routerSettings(type), {
      ...values,
      ...staged.changes,
    });
  }
});

it("names where the connection goes", () => {
  expect(addressOf({ simulated: true, host: "x", port: 1 })).toBe(
    "the simulator",
  );
  expect(addressOf({ simulated: false, host: "10.0.40.22", port: 5254 })).toBe(
    "10.0.40.22:5254",
  );
  expect(
    changeSummary(connectionModel("evertz-quartz"), {
      levelSystem: "magnum",
      reconnectDelayMs: 3000,
    }),
  ).toBe("Level system → MAGNUM (V, A–U, W–Z) · Reconnect delay → 3000 ms");
  expect(
    changeSummary(connectionModel("evertz-quartz"), {
      levels: 2,
      port: 24,
      host: "a",
    }),
  ).toBe("3 settings");
});
