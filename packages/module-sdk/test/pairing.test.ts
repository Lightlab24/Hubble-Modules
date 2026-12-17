import { expect, it } from "vitest";
import { ModuleManifestSchema } from "../src/index.js";

const field = {
  id: "pairingKey",
  label: "Pairing key",
  type: "text",
  secret: true,
  required: false,
  default: "",
};
const manifest = {
  formatVersion: 1,
  id: "pairing-example",
  name: "Pairing example",
  version: "1.0.0",
  apiVersion: 1,
  configVersion: 1,
  host: {
    minimumVersion: "2.5.0-beta.3",
    requiredFeatures: ["module-save-secret-v1", "module-settings-v1"],
  },
  entry: "module.mjs",
  files: ["module.mjs"],
  capabilities: [],
  settings: [field],
  pairing: { setting: field.id },
  actions: [],
  feedback: [],
};

it("allows only an opted-in, optional secret on the connection itself", () => {
  expect(ModuleManifestSchema.parse(manifest).pairing).toEqual(
    manifest.pairing,
  );
  for (const override of [
    { host: { minimumVersion: "2.5.0-beta.3" } },
    { pairing: { setting: "absent" } },
    { pairing: { setting: field.id, connectionId: "another" } },
    { settings: [{ ...field, secret: false }] },
    { settings: [{ ...field, default: "preset" }] },
    { settings: [{ ...field, required: true }] },
    { instanceScope: "workspace" },
    { settingsUpdate: "live" },
  ]) {
    expect(
      ModuleManifestSchema.safeParse({ ...manifest, ...override }).success,
    ).toBe(false);
  }
});
