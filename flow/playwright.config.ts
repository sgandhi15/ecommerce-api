import { defineConfig } from '@playwright/test';
import { SITE_URL } from './tests/site';

/*
 * By default the tests run against the built site (`pnpm build` first),
 * served by `astro preview` exactly as the API serves it: under /flow/.
 * With FLOW_TEST_URL set they run against that URL instead (no local server),
 * e.g. the deployed copy. They use the installed Google Chrome.
 */
const PORT = 4329;
const remote = !!process.env.FLOW_TEST_URL;

export default defineConfig({
  testDir: 'tests',
  fullyParallel: true,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: SITE_URL,
    channel: 'chrome',
  },
  webServer: remote
    ? undefined
    : {
        // --ignore-lock: always run in the foreground, so Playwright owns the server
        command: `pnpm exec astro preview --port ${PORT} --ignore-lock`,
        url: SITE_URL,
        reuseExistingServer: !process.env.CI,
      },
});
