import { defineConfig } from '@playwright/test';

/*
 * Smoke tests against the built page (`pnpm build` first), served by
 * `astro preview` under /flow/ like the API serves it. Set FLOW_TEST_URL to
 * test another copy instead, e.g. the deployed one.
 */
const PORT = 4329;
const url = process.env.FLOW_TEST_URL ?? `http://localhost:${PORT}/flow/`;

export default defineConfig({
  testDir: 'tests',
  fullyParallel: true,
  reporter: 'list',
  use: { baseURL: url, channel: 'chrome' },
  webServer: process.env.FLOW_TEST_URL
    ? undefined
    : {
        command: `pnpm exec astro preview --port ${PORT} --ignore-lock`,
        url,
        reuseExistingServer: true,
      },
});
