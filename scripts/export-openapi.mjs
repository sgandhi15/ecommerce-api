/*
 * Saves the API's Swagger (OpenAPI) document as flow/src/data/openapi.json.
 * The flow site (see flow/) reads it at build time to generate the static API
 * reference, so the reference works without the API running.
 *
 * Needs the API running:  pnpm docs:openapi
 * Somewhere else:         API_URL=http://localhost:4000 pnpm docs:openapi
 * Then rebuild the site:  pnpm build:flow
 */
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const apiUrl = (process.env.API_URL || 'http://localhost:3000').replace(
  /\/$/,
  '',
);
const target = fileURLToPath(
  new URL('../flow/src/data/openapi.json', import.meta.url),
);

const response = await fetch(`${apiUrl}/api-json`).catch((error) => {
  throw new Error(
    `Could not reach ${apiUrl} - start the API first (${error.message})`,
  );
});
if (!response.ok) {
  throw new Error(`${apiUrl}/api-json answered ${response.status}`);
}
const spec = await response.json();

await writeFile(target, `${JSON.stringify(spec, null, 2)}\n`);
console.log(
  `Wrote ${Object.keys(spec.paths).length} paths to flow/src/data/openapi.json`,
);
