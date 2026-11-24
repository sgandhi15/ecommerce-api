import { DEFAULT_SCENARIO } from './scenarios';

/** The site's base path, always with a trailing slash ("/flow/"). */
const BASE = import.meta.env.BASE_URL.replace(/\/?$/, '/');

export const url = (path = '') => BASE + path;

/** The flow page of one operation; the default operation lives at the root. */
export const flowUrl = (id: string) =>
  id === DEFAULT_SCENARIO ? url() : url(`${id}/`);
