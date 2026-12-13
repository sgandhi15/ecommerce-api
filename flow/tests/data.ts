/*
 * The site's own data, read by the tests so they check every operation
 * rather than a hand-picked few.
 */
import { readFileSync } from 'node:fs';
import { DEFAULT_SCENARIO, anchorFor, scenarios } from '../src/lib/scenarios';

export { DEFAULT_SCENARIO, anchorFor, scenarios };

/** A flow page's path below the site's base ('' = the index). */
export const flowPath = (id: string) => (id === DEFAULT_SCENARIO ? '' : `${id}/`);

const METHODS = ['get', 'post', 'put', 'patch', 'delete'];
const spec = JSON.parse(
  readFileSync(new URL('../src/data/openapi.json', import.meta.url), 'utf8'),
) as { paths: Record<string, Record<string, { summary?: string; security?: unknown[] }>> };

/** Every operation in the Swagger document, in document order. */
export const operations = Object.entries(spec.paths).flatMap(([path, item]) =>
  METHODS.filter((method) => item[method]).map((method) => ({
    method: method.toUpperCase(),
    path,
    summary: item[method].summary ?? '',
    guarded: !!item[method].security?.length,
    id: anchorFor(method.toUpperCase(), path),
  })),
);
