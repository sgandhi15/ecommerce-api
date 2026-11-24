// @ts-check
import { defineConfig } from 'astro/config';
import svelte from '@astrojs/svelte';

// The site is served by the NestJS app from public/, at /flow.
export default defineConfig({
  base: '/flow',
  trailingSlash: 'always',
  outDir: '../public/flow',
  integrations: [svelte()],
  // pages are prefetched on hover, so switching pages feels instant
  prefetch: { prefetchAll: true, defaultStrategy: 'hover' },
  devToolbar: { enabled: false },
});
