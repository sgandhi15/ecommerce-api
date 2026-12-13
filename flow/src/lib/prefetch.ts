/*
 * Instant page switches: fetch a page's HTML when a link is pointed at,
 * focused or pressed, keep it in memory, and hand it to the ClientRouter
 * when that link is followed. Pages fetched on a click (or back / forward)
 * are kept the same way.
 *
 * Astro's own prefetch (`<link rel="prefetch">`) is not used: the router
 * fetches the page again on click, and since HTML is served with
 * `must-revalidate` / `no-cache`, the browser goes back to the network every
 * time, so the prefetch was wasted and every click waited for a round trip.
 *
 * Kept tiny and dependency-free (no imports from the data modules), since
 * it ships on every page.
 */
import type { TransitionBeforePreparationEvent } from 'astro:transitions/client';

const BASE = import.meta.env.BASE_URL.replace(/\/?$/, '/');
/** A kept page is reused for this long, then fetched again (picks up deploys). */
const MAX_AGE = 5 * 60_000;
/** Pointing at a link this long counts as intent (skips links merely crossed). */
const HOVER_DELAY = 60;

interface Entry {
  at: number;
  html: Promise<string | null>;
}

const pages = new Map<string, Entry>();

/** The cache key of a same-site page link, or null for anything else. */
function keyOf(href: string): string | null {
  const target = new URL(href, location.href);
  if (target.origin !== location.origin || !target.pathname.startsWith(BASE)) return null;
  // files (og.png, favicon.svg…) are not pages
  if (/\.[a-z0-9]+$/i.test(target.pathname) && !target.pathname.endsWith('.html')) return null;
  return target.pathname + target.search;
}

function fetchPage(key: string): Entry['html'] {
  return fetch(key, { credentials: 'same-origin' })
    .then((res) => {
      const type = res.headers.get('content-type') ?? '';
      return res.ok && !res.redirected && type.startsWith('text/html') ? res.text() : null;
    })
    .catch(() => null);
}

function get(key: string): Entry | undefined {
  const entry = pages.get(key);
  if (entry && Date.now() - entry.at > MAX_AGE) {
    pages.delete(key);
    return undefined;
  }
  return entry;
}

function load(key: string): Entry {
  const entry: Entry = { at: Date.now(), html: fetchPage(key) };
  pages.set(key, entry);
  // a failed fetch is not kept, so the next attempt tries again
  void entry.html.then((html) => html === null && pages.get(key) === entry && pages.delete(key));
  return entry;
}

export function prefetch(href: string) {
  const key = keyOf(href);
  if (!key || key === location.pathname + location.search || get(key)) return;
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (connection?.saveData) return;
  load(key);
}

const linkOf = (target: EventTarget | null) =>
  target instanceof Element
    ? target.closest<HTMLAnchorElement>('a[href]:not([download]):not([target="_blank"])')
    : null;

let hoverTimer = 0;
document.addEventListener(
  'pointerover',
  (event) => {
    const link = linkOf(event.target);
    if (!link) return;
    clearTimeout(hoverTimer);
    hoverTimer = window.setTimeout(() => prefetch(link.href), HOVER_DELAY);
  },
  { passive: true },
);
document.addEventListener(
  'pointerout',
  (event) => {
    if (linkOf(event.target)) clearTimeout(hoverTimer);
  },
  { passive: true },
);
for (const type of ['pointerdown', 'touchstart', 'focusin'] as const) {
  document.addEventListener(
    type,
    (event) => {
      const link = linkOf(event.target);
      if (link) prefetch(link.href);
    },
    { passive: true },
  );
}

let parser: DOMParser | undefined;

/** Wait for the stylesheets the new page adds, so it never shows unstyled. */
function loadNewStyles(doc: Document) {
  const loads: Promise<unknown>[] = [];
  for (const link of doc.querySelectorAll<HTMLLinkElement>('head link[rel=stylesheet]')) {
    const href = link.getAttribute('href');
    if (!href || document.querySelector(`link[rel=stylesheet][href="${CSS.escape(href)}"]`)) {
      continue;
    }
    const preload = document.createElement('link');
    preload.rel = 'preload';
    preload.as = 'style';
    preload.href = href;
    loads.push(
      new Promise((resolve) => {
        preload.onload = preload.onerror = resolve;
      }),
    );
    document.head.append(preload);
  }
  return Promise.all(loads);
}

document.addEventListener('astro:before-preparation', (event) => {
  const prep = event as TransitionBeforePreparationEvent;
  if (prep.formData) return;
  const key = keyOf(prep.to.href);
  if (!key) return;
  // not prefetched (a quick click, back / forward): fetch it now, and keep it
  // so going back to it later is instant too
  const entry = get(key) ?? load(key);
  const fallback = prep.loader;
  prep.loader = async () => {
    const html = await entry.html;
    if (prep.signal.aborted) return;
    if (html === null) return fallback();
    parser ??= new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    doc.querySelectorAll('noscript').forEach((el) => el.remove());
    // a page without the router: let the browser load it normally
    if (!doc.querySelector('[name="astro-view-transitions-enabled"]')) {
      prep.preventDefault();
      return;
    }
    prep.newDocument = doc;
    await loadNewStyles(doc);
  };
});
