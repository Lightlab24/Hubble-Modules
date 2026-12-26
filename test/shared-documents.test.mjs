import assert from "node:assert/strict";
import test from "node:test";
import {
  ModuleManifestSchema,
  ModuleWorkspaceDocumentsSchema,
  moduleDocumentKey,
} from "../packages/module-sdk/dist/index.js";

const members = ["example-editor", "example-viewer"];
const features = [
  "host-service-registry-v1",
  "module-documents-v1",
  "module-workspace-instances-v1",
  "module-shared-documents-v1",
];
const document = {
  id: "library",
  label: "Library",
  version: 1,
  sharedBy: members,
};
const manifest = {
  formatVersion: 1,
  apiVersion: 1,
  configVersion: 1,
  id: members[0],
  name: "Editor",
  version: "1.0.0",
  instanceScope: "workspace",
  host: { minimumVersion: "2.5.0-beta.10", requiredFeatures: features },
  entry: "module.mjs",
  files: ["module.mjs"],
  capabilities: ["host.documents"],
  settings: [],
  actions: [],
  feedback: [],
  documents: [document],
};

test("a shared declaration requires workspace scope, membership and feature support", () => {
  for (const id of members) {
    const parsed = ModuleManifestSchema.parse({ ...manifest, id });
    assert.deepEqual(parsed.documents, [{ ...document, defaultValue: null }]);
  }
  for (const changes of [
    { instanceScope: "connection" },
    { id: "example-unrelated" },
    { capabilities: [] },
    { host: { ...manifest.host, requiredFeatures: features.slice(0, -1) } },
    ...[
      { sharedBy: [manifest.id] },
      { sharedBy: [manifest.id, manifest.id] },
      { defaultValue: { counter: 1 } },
      { migrate: true },
    ].map((change) => ({ documents: [{ ...document, ...change }] })),
  ]) {
    assert.throws(() => ModuleManifestSchema.parse({ ...manifest, ...changes }));
  }
});

test("shared storage distinguishes private documents and exact participant groups", () => {
  const record = {
    id: document.id,
    version: 1,
    value: { counter: 5 },
    revision: "a7340f55-d66a-482d-9215-f3920657fb78",
    owner: { kind: "shared", moduleIds: members },
  };
  const owners = [
    record.owner,
    { kind: "shared", moduleIds: [...members, "example-writer"] },
    { kind: "host", moduleId: members[0], capabilityId: members[0] },
  ];
  const records = owners.map((owner) => ({ ...record, owner }));
  assert.deepEqual(ModuleWorkspaceDocumentsSchema.parse(records), records);
  assert.equal(new Set(records.map(moduleDocumentKey)).size, records.length);
  assert.throws(() => ModuleWorkspaceDocumentsSchema.parse([record, record]));
});
