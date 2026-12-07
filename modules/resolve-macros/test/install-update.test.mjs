import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { installUpdate } from "../tools/install-update.mjs";

const archive = Buffer.from("Resolve release fixture");
const workspaceId = "388d8f89-87a1-4b35-8e04-a86915e3ef14";
const id = "lightlab-resolve";
const update = {
  moduleId: id,
  version: "1.2.11",
  digest: createHash("sha256").update(archive).digest("hex"),
};
const old = { moduleId: id, version: "1.0.3", digest: "b".repeat(64) };

function host() {
  const selection = {
    workspaceId,
    capabilityId: id,
    enabled: true,
    linkedPath: null,
    binding: { package: old, pinned: false },
  };
  const state = {
    workspaceId,
    hostSelections: [selection],
    packages: [{ identity: old }],
    running: [],
    draftRevision: 3,
  };
  const operations = [];
  async function request(q) {
    operations.push(q.operation);
    if (q.operation === "import-archive") {
      assert.deepEqual(Buffer.from(q.archive, "base64"), archive);
      state.packages.push({ identity: update });
      state.draftRevision++;
    } else if (q.operation === "host-select") {
      assert.equal(q.expectedDraftRevision, state.draftRevision);
      assert.equal(q.workspaceId, workspaceId);
      assert.equal(q.capabilityId, id);
      assert.equal(q.pinned, selection.binding.pinned);
      assert.deepEqual(q.identity, update);
      selection.binding.package = q.identity;
      state.running = [
        {
          scope: { kind: "host", workspaceId, capabilityId: id },
          identity: update,
          status: "running",
        },
      ];
    } else assert.equal(q.operation, "list");
    return { status: "ok", state: structuredClone(state) };
  }
  return { request, operations, state, selection };
}

test("imports exact archive, selects existing binding and verifies active worker", async () => {
  const h = host();
  await installUpdate(archive, h.request, workspaceId);
  await installUpdate(archive, h.request, workspaceId);
  assert.deepEqual(h.operations, [
    "list",
    "import-archive",
    "host-select",
    "list",
  ]);
});

test("a different workspace or a newer selection stops before import", async () => {
  const h = host();
  await assert.rejects(
    installUpdate(archive, h.request, "another"),
    /workspace/,
  );
  h.selection.binding.package = { ...old, version: "1.3.1" };
  await assert.rejects(installUpdate(archive, h.request), /updates Resolve/);
  assert.deepEqual(h.operations, ["list", "list"]);
});

test("does not overwrite a changed selection during import", async () => {
  const h = host();
  await assert.rejects(
    installUpdate(archive, async (input) => {
      if (input.operation === "import-archive")
        h.selection.binding.package = { ...old, digest: "c".repeat(64) };
      return h.request(input);
    }),
    /changed during import/,
  );
  assert.deepEqual(h.operations, ["list", "import-archive"]);
});
