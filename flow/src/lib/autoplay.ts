/*
 * Acting on clicks that happen before the page's JavaScript has loaded.
 *
 * A tiny script inlined in the page head (Shell.astro) runs before anything
 * can be clicked and notes two things for the flow player to pick up when it
 * starts:
 *
 *  - "Play when you get there": links marked data-autoplay (the flow
 *    sidebar, "Watch the flow →") start the flow they open. Loading a page
 *    directly, refreshing or going back does not, so a shared link never
 *    starts moving on its own.
 *  - The stage control clicked while the player was still loading (Play, a
 *    step dot, a "What if…" outcome), so that click is not lost.
 */
export const AUTOPLAY_KEY = 'flow:autoplay';

declare global {
  interface Window {
    /** set by the inline script in Shell.astro: "play", "step:3", "variant:1" */
    __flowEarly?: string;
  }
}

/** How long an autoplay link's note waits for its page to start. */
const AUTOPLAY_WINDOW = 10_000;

/**
 * Whether this page was opened by an autoplay link (asks only once).
 *
 * Only the page the note is for consumes it: the page you are leaving may
 * finish loading after the click and must not swallow the note meant for the
 * next one. A note that was never picked up expires.
 */
export function takeAutoplay(): boolean {
  try {
    const note = JSON.parse(sessionStorage.getItem(AUTOPLAY_KEY) ?? 'null') as {
      path: string;
      at: number;
    } | null;
    if (!note) return false;
    const fresh = Date.now() - note.at < AUTOPLAY_WINDOW;
    if (note.path === location.pathname || !fresh) sessionStorage.removeItem(AUTOPLAY_KEY);
    return fresh && note.path === location.pathname;
  } catch {
    return false;
  }
}

/** The stage control clicked before the player was ready, if any (asks only once). */
export function takeEarlyClick(): { action: string; index: number } | null {
  const early = window.__flowEarly;
  delete window.__flowEarly;
  if (!early) return null;
  const [action, index] = early.split(':');
  return { action, index: Number(index) || 0 };
}
