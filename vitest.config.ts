import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    include: [
      "modules/**/test/**/*.test.ts",
      "test/fixtures/**/test/**/*.test.ts",
      "packages/**/test/**/*.test.ts",
    ],
    exclude: [
      "packages/module-tools/**",
      // These use node:test and run through scripts/modules.mjs test <module>.
      "modules/aja-fshdr/test/**",
      "modules/cyanview-config/test/**",
      "modules/resolve-macros/test/**",
      "modules/venice-camera-control/test/**",
      "templates/**",
      "**/node_modules/**",
      "**/dist/**",
    ],
    testTimeout: 15000,
    // Several agents share one Mac. The default is nearly one worker per core.
    maxWorkers: 4,
  },
});
