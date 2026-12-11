import { defineConfig } from '@playwright/test';
// CYANVIEW_PREVIEW_PORT moves the preview (tools/preview.ts reads it too), so two checkouts can run the suite at once.
const origin = 'http://127.0.0.1:' + (process.env.CYANVIEW_PREVIEW_PORT || 43127);
export default defineConfig({
  testDir: './e2e', workers: 1, fullyParallel: false, timeout: 30000,
  reporter: [['list'], ['json', { outputFile: 'artifacts/ui-results.json' }]],
  outputDir: 'artifacts/ui-test-results',
  use: { baseURL: origin, viewport: { width: 1600, height: 1100 }, colorScheme: 'dark', screenshot: 'only-on-failure', trace: 'retain-on-failure' },
  webServer: { command: 'pnpm preview', url: origin, reuseExistingServer: false, timeout: 15000 },
});
