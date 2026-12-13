// @ts-check
import { defineConfig } from 'astro/config';
import svelte from '@astrojs/svelte';

/*
 * One static page. Built for the NestJS app (served from public/ at /flow) by
 * default; `pnpm build:cf` builds it for Cloudflare at sarthak.page/ecommerce-api.
 */
export default defineConfig({
  base: process.env.FLOW_BASE ?? '/flow',
  outDir: process.env.FLOW_OUT_DIR ?? '../public/flow',
  site: process.env.FLOW_SITE || undefined,
  trailingSlash: 'always',
  integrations: [svelte()],
  devToolbar: { enabled: false },
  build: { inlineStylesheets: 'always' },
});
