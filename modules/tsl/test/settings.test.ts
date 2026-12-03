import { expect, it } from "vitest";
import manifest from "../src/manifest.js";
import { PAGE_SETTINGS } from "../src/page.js";

// Every setting this module has is set on its own page's Setup tab, and Hubble's Module
// Connections leaves the settings a page lists to that page. So the module declares none
// outside the page: one place to set TSL up (asked Dec 2, 2026).
it("declares only the settings its page saves", () => {
  const section = manifest.pages![0]!.sections[0]!;
  expect(section.type === "custom" && section.settings).toEqual([
    ...PAGE_SETTINGS,
  ]);
  expect(manifest.settings.map((field) => field.id).sort()).toEqual(
    [...PAGE_SETTINGS].sort(),
  );
  expect(manifest.settings.some((field) => field.id === "routingPeer")).toBe(
    false,
  );
});
