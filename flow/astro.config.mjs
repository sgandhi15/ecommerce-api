// @ts-check
import { defineConfig } from 'astro/config';
import svelte from '@astrojs/svelte';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

/*
 * By default the site is built for the NestJS app, which serves it from
 * public/ at /flow. `pnpm build:cf` builds the same site for Cloudflare, at
 * sarthak.page/ecommerce-api (see wrangler.jsonc).
 */
const base = process.env.FLOW_BASE ?? '/flow';
const outDir = process.env.FLOW_OUT_DIR ?? '../public/flow';
// The public origin, when there is one: link previews need absolute URLs.
const site = process.env.FLOW_SITE || undefined;

/**
 * Adds <link rel="modulepreload"> for every script a page will run.
 *
 * Without it the browser finds them one level at a time: the page, then the
 * island's script, then the Svelte runtime that script imports - three round
 * trips before the flow player can start. With it they all download at once,
 * straight after the HTML.
 * @returns {import('astro').AstroIntegration}
 */
function modulePreload() {
  return {
    name: 'flow:modulepreload',
    hooks: {
      'astro:build:done': async ({ dir }) => {
        const root = fileURLToPath(dir);
        const prefix = base.replace(/\/?$/, '/');
        /** @type {Map<string, string[]>} */
        const importsOf = new Map();
        /** Static imports of a built script, as site paths ("/flow/_astro/x.js"). */
        const imports = async (/** @type {string} */ src) => {
          if (!importsOf.has(src)) {
            importsOf.set(src, []);
            const code = await readFile(join(root, src.slice(prefix.length)), 'utf8').catch(() => '');
            const found = [...code.matchAll(/(?:\bfrom|\bimport)\s*["'`](\.\.?\/[^"'`]+\.js)["'`]/g)].map(
              ([, rel]) => posix.join(posix.dirname(src), rel),
            );
            importsOf.set(src, found);
          }
          return /** @type {string[]} */ (importsOf.get(src));
        };

        const pages = (await readdir(root, { recursive: true })).filter((f) => f.endsWith('.html'));
        for (const page of pages) {
          const file = join(root, page);
          const html = await readFile(file, 'utf8');
          const entries = [
            ...html.matchAll(/\b(?:component-url|renderer-url)="([^"]+)"/g),
            ...html.matchAll(/<script type="module" src="([^"]+)"/g),
          ].map(([, src]) => src);
          const inHead = new Set(
            [...html.matchAll(/<script type="module" src="([^"]+)"/g)].map(([, src]) => src),
          );
          const all = new Set();
          const visit = async (/** @type {string} */ src) => {
            if (all.has(src) || !src.startsWith(prefix)) return;
            all.add(src);
            for (const dep of await imports(src)) await visit(dep);
          };
          for (const src of entries) await visit(src);
          // module scripts in the head are found by the browser anyway
          const links = [...all]
            .filter((src) => !inHead.has(src))
            .map((src) => `<link rel="modulepreload" href="${src}">`)
            .join('');
          if (links) await writeFile(file, html.replace('</head>', `${links}</head>`));
        }
      },
    },
  };
}

export default defineConfig({
  base,
  site,
  trailingSlash: 'always',
  outDir,
  integrations: [svelte(), modulePreload()],
  // Off: src/lib/prefetch.ts prefetches pages itself and hands them to the
  // router (Astro's prefetch was fetched again on every click).
  prefetch: false,
  devToolbar: { enabled: false },
});
