/*
 * Renders the link-preview card (src/pages/og-image.astro) into public/og.png.
 * Run `pnpm og` after changing the diagram or the card; it builds the site,
 * serves it, and screenshots the card with the installed Google Chrome.
 */
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = fileURLToPath(new URL('../public/og.png', import.meta.url));
const PORT = 4331;

const build = spawnSync('pnpm', ['exec', 'astro', 'build'], { cwd: root, stdio: 'inherit' });
if (build.status !== 0) process.exit(build.status ?? 1);

const server = spawn('pnpm', ['exec', 'astro', 'preview', '--port', String(PORT), '--ignore-lock'], {
  cwd: root,
  stdio: 'ignore',
  detached: true,
});
try {
  const url = `http://localhost:${PORT}/flow/og-image/`;
  for (let i = 0; i < 100; i++) {
    if (await fetch(url).then((r) => r.ok).catch(() => false)) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  const browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await page.goto(url);
  await page.waitForTimeout(400); // let the node highlight settle
  await page.screenshot({ path: out, animations: 'disabled' });
  await browser.close();
  console.log(`Wrote ${out}`);
} finally {
  process.kill(-server.pid);
}
