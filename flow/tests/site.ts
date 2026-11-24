/*
 * Where the site under test lives. By default the local build, served by
 * `astro preview` under /flow/ (see playwright.config.ts); set FLOW_TEST_URL
 * to test a deployed copy, e.g.
 *   FLOW_TEST_URL=https://sarthak.page/ecommerce-api/ pnpm test
 */
export const SITE_URL = process.env.FLOW_TEST_URL ?? 'http://localhost:4329/flow/';

const BASE_PATH = new URL(SITE_URL).pathname;
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Matches a page URL by its path below the site's base ('' = the index). */
export const at = (path: string) => new RegExp(`${escape(BASE_PATH + path)}$`);
