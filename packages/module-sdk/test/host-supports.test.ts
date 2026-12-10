import { expect, it } from "vitest";
import { hostSupports } from "../src/index.js";

it("answers no for every feature on a Hubble that hands a module no list", () => {
  expect(hostSupports({}, "module-matrix-summary-v1")).toBe(false);
  expect(hostSupports({ hostFeatures: [] }, "module-matrix-summary-v1")).toBe(
    false,
  );
  const context = { hostFeatures: ["module-matrix-summary-v1"] };
  expect(hostSupports(context, "module-matrix-summary-v1")).toBe(true);
  expect(hostSupports(context, "module-matrix-cell-states-v1")).toBe(false);
});
