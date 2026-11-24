import { defineConfig } from '@playwright/test';

/*
 * Tests run against the built site (`pnpm build` first), served by
 * `astro preview` exactly as the API serves it: under /flow/.
 * They use the locally installed Google Chrome (channel: 'chrome').
 */
const PORT = 4329;

export default defineConfig({
  testDir: 'tests',
  fullyParallel: true,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${PORT}/flow/`,
    channel: 'chrome',
  },
  webServer: {
    // --ignore-lock: always run in the foreground, so Playwright owns the server
    command: `pnpm exec astro preview --port ${PORT} --ignore-lock`,
    url: `http://localhost:${PORT}/flow/`,
    reuseExistingServer: !process.env.CI,
  },
});
