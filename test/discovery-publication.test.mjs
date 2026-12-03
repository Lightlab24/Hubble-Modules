import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { readFile } from "node:fs/promises";
import { legacyCatalogSubset } from "../scripts/legacy-catalog.mjs";
import { signCatalog, validateUpdate } from "../scripts/catalog-policy.mjs";
import { verifyModuleCatalog } from "../scripts/sdk-validation.mjs";
const old = JSON.parse(
  await readFile(
    new URL(
      "../templates/legacy/simulator/hubble-module.json",
      import.meta.url,
    ),
    "utf8",
  ),
);
const release = (manifest) => ({
  identity: {
    moduleId: manifest.id,
    version: manifest.version,
    digest: "a".repeat(64),
  },
  manifest,
  url: `https://github.com/Lightlab24/Hubble-Modules/releases/download/module-${manifest.id}-v${manifest.version}/${manifest.id}-${manifest.version}.hubble-module`,
  bytes: 10,
  notes: "Fixture",
  channel: "stable",
  status: "active",
  publishedAt: new Date().toISOString(),
});
test("signed v2 discovery retains unknown future manifests without adding them to legacy readers", () => {
  const catalog = {
    formatVersion: 2,
    sequence: 10,
    issuedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 86400000).toISOString(),
    releases: [
      release(old),
      release({ ...old, version: "1.0.0", host: { minimumVersion: "2.0.0" } }),
      release({
        id: "future-module",
        name: "Future",
        version: "3.0.0",
        formatVersion: 3,
        apiVersion: 7,
        future: { flag: true },
      }),
    ],
  };
  const key = generateKeyPairSync("ed25519");
  const keys = {
    fixture: key.publicKey.export({ type: "spki", format: "pem" }).toString(),
  };
  const signed = signCatalog(
    catalog,
    "fixture",
    key.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    keys,
  );
  assert.equal(verifyModuleCatalog(signed, keys).releases.length, 3);
  const legacy = legacyCatalogSubset(catalog);
  assert.equal(legacy.formatVersion, 1);
  assert.deepEqual(legacy.releases, [catalog.releases[0]]);
  // The newest version of a module can't leave the catalog.
  assert.throws(
    () =>
      validateUpdate(
        {
          ...catalog,
          sequence: 11,
          releases: catalog.releases.filter(
            (item) => item !== catalog.releases[2],
          ),
        },
        catalog,
      ),
    /Drop only replaced versions/,
  );
});

test("a version a newer one replaced can leave the catalog, a withdrawn one can't", () => {
  const at = (version, extra = {}) =>
    release({ ...old, version, host: { minimumVersion: "2.0.0" }, ...extra });
  const base = {
    formatVersion: 2,
    sequence: 20,
    issuedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 86400000).toISOString(),
    releases: [
      at("1.0.0"),
      { ...at("1.0.1"), status: "withdrawn" },
      at("1.1.0"),
      { ...at("1.2.0"), channel: "beta" },
    ],
  };
  // 1.0.0 and 1.1.0 are replaced by 1.2.0, so both may go.
  const slim = validateUpdate(
    { ...base, sequence: 21, releases: [base.releases[1], base.releases[3]] },
    base,
  );
  assert.deepEqual(
    slim.releases.map((item) => item.identity.version),
    ["1.0.1", "1.2.0"],
  );
  // A withdrawn version stays, so no Hubble admits it again.
  assert.throws(
    () =>
      validateUpdate(
        {
          ...base,
          sequence: 21,
          releases: [base.releases[2], base.releases[3]],
        },
        base,
      ),
    /Keep withdrawn entries/,
  );
  // A replaced version must be replaced by an active one still listed.
  assert.throws(
    () =>
      validateUpdate(
        {
          ...base,
          sequence: 21,
          releases: [base.releases[0], base.releases[1]],
        },
        base,
      ),
    /Drop only replaced versions: .* 1\.1\.0/,
  );
  // What stays still can't change.
  assert.throws(
    () =>
      validateUpdate(
        {
          ...base,
          sequence: 21,
          releases: [base.releases[1], { ...base.releases[3], bytes: 11 }],
        },
        base,
      ),
    /Published bytes is immutable/,
  );
});
