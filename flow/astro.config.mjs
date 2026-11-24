// @ts-check
import { defineConfig } from 'astro/config';
import svelte from '@astrojs/svelte';

/*
 * By default the site is built for the NestJS app, which serves it from
 * public/ at /flow. `pnpm build:cf` builds the same site for Cloudflare, at
 * sarthak.page/ecommerce-api (see wrangler.jsonc).
 */
const base = process.env.FLOW_BASE ?? '/flow';
const outDir = process.env.FLOW_OUT_DIR ?? '../public/flow';

export default defineConfig({
  base,
  trailingSlash: 'always',
  outDir,
  integrations: [svelte()],
  // pages are prefetched on hover, so switching pages feels instant
  prefetch: { prefetchAll: true, defaultStrategy: 'hover' },
  devToolbar: { enabled: false },
});
