import { createPrivateKey, createPublicKey, sign } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  ModuleCatalogSchema,
  verifyModuleCatalog,
  inspectModulePackage,
} from "./sdk-validation.mjs";
import { compareModuleVersions } from "../packages/module-sdk/dist/compatibility.js";

export const repository = "Lightlab24/Hubble-Modules";

// Retired modules keep their published history, which can still be withdrawn, but no new
// release of them can enter the catalog.
export const retiredModules = new Map([
  [
    "hubble-tally-switch",
    "TALLY Switch is retired: its camera-to-router routing is the Routing tab in TSL Tally 1.4.0 and later",
  ],
  [
    "hubble-ccc",
    "CCC is retired: use the Cyanview module (lightlab-cyanview-config) for camera control",
  ],
]);

export function releaseAsset(entry) {
  const { moduleId, version } = entry.identity;
  if (moduleId === "hubble-mock" && entry.status !== "withdrawn")
    throw Error("Mock modules cannot be released on any channel");
  const tag = `module-${moduleId}-v${version}`;
  const filename = `${moduleId}-${version}.hubble-module`;
  const url = `https://github.com/${repository}/releases/download/${tag}/${filename}`;
  if (entry.url !== url)
    throw Error("Catalog package URL must name its immutable module release");
  return { tag, filename };
}

export function validateUpdate(raw, previous) {
  const next = ModuleCatalogSchema.parse(raw);
  if (previous && next.sequence <= previous.sequence)
    throw Error("Catalog sequence must increase");
  for (const entry of next.releases) releaseAsset(entry);
  for (const entry of next.releases) {
    const retired = retiredModules.get(entry.identity.moduleId);
    const known = previous?.releases.some(
      (old) =>
        old.identity.moduleId === entry.identity.moduleId &&
        old.identity.version === entry.identity.version,
    );
    if (retired && !known) throw Error(retired);
  }
  for (const old of previous?.releases ?? []) {
    const entry = next.releases.find(
      (item) =>
        item.identity.moduleId === old.identity.moduleId &&
        item.identity.version === old.identity.version,
    );
    if (!entry) {
      // The signed catalog has a size limit every Hubble enforces, so a version that a newer
      // one replaced may leave it (user, Dec 3 2026). Copies already installed keep working;
      // only downloading that version again stops. A withdrawn version always stays, or a
      // Hubble that saw the withdrawal would admit it again, and a module always keeps a
      // newer active version, so no module leaves the catalog this way.
      if (old.status !== "active")
        throw Error(
          "Keep withdrawn entries; a Hubble would admit a dropped withdrawn version again",
        );
      const replaced = next.releases.some(
        (item) =>
          item.identity.moduleId === old.identity.moduleId &&
          item.status === "active" &&
          compareModuleVersions(item.identity.version, old.identity.version) >
            0,
      );
      if (!replaced)
        throw Error(
          `Drop only replaced versions: ${old.identity.moduleId} ${old.identity.version} has no newer active version`,
        );
      continue;
    }
    for (const key of ["identity", "manifest", "url", "bytes", "publishedAt"]) {
      if (!isDeepStrictEqual(entry[key], old[key]))
        throw Error(`Published ${key} is immutable`);
    }
  }
  return next;
}

export function validateArchive(entry, bytes) {
  const actual = inspectModulePackage(bytes);
  if (actual.manifest.id === "hubble-mock")
    throw Error("Mock module archives cannot be published");
  const retired = retiredModules.get(actual.manifest.id);
  if (retired) throw Error(retired);
  if (
    bytes.length !== entry.bytes ||
    actual.digest !== entry.identity.digest ||
    !isDeepStrictEqual(actual.manifest, entry.manifest)
  ) {
    throw Error("Downloaded archive differs from the reviewed catalog");
  }
}

export function signCatalog(catalog, keyId, pem, publicKeys) {
  const key = createPrivateKey(pem);
  if (key.asymmetricKeyType !== "ed25519")
    throw Error("Use an Ed25519 signing key");
  const derived = createPublicKey(key)
    .export({ type: "spki", format: "pem" })
    .toString();
  if (publicKeys[keyId] !== derived)
    throw Error("Signing key does not match the committed public key");
  const payload = Buffer.from(JSON.stringify(catalog));
  const envelope = {
    formatVersion: 1,
    keyId,
    payload: payload.toString("base64"),
    signature: sign(null, payload, key).toString("base64"),
  };
  verifyModuleCatalog(envelope, publicKeys);
  return envelope;
}
