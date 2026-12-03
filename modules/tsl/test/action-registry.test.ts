import { describe, expect, it } from "vitest";
import manifest from "../src/manifest.js";
import { actionSchemas } from "../src/actions.js";

describe("module-owned action registry", () => {
  it("supplies exactly the action IDs advertised to Hubble", () => {
    expect(Object.keys(actionSchemas).sort()).toEqual(
      manifest.actions
        .filter((action) => action.legacy)
        .map((action) => action.id)
        .sort(),
    );
  });
  it("each validator requires its own stable action ID", () => {
    for (const [id, schema] of Object.entries(actionSchemas)) {
      const result = schema.safeParse({ type: "unrelated.module-action" });
      expect(result.success, id).toBe(false);
      if (!result.success)
        expect(
          result.error.issues.some((issue) => issue.path[0] === "type"),
          id,
        ).toBe(true);
    }
  });
});

it("connects to routers and other receivers, with only their control actions allowed", () => {
  expect(manifest.host).toMatchObject({
    requiredFeatures: expect.arrayContaining(["module-exchange-peers-v1"]),
  });
  expect(manifest.exchange?.peers).toEqual([
    // Routing on tally is this module's own since TALLY Switch was merged in: routers, not Follow.
    { data: "router", version: 1, actions: ["route"] },
    // What routers have on their outputs, to show whether a route was made: read only.
    { data: "routes", version: 1, actions: [] },
    { data: "matrix-columns", version: 1, actions: ["set-column-indication"] },
  ]);
});
