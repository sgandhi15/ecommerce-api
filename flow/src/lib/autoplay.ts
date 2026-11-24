/*
 * "Play when you get there": links marked data-autoplay (the flow sidebar,
 * "Watch the flow →") start the flow they open. Loading a page directly,
 * refreshing or going back does not, so a shared link never starts moving on
 * its own.
 */
const KEY = 'flow:autoplay';

/** Remember that the page this link opens should start playing. */
export function watchAutoplayLinks() {
  // Capture phase: the router handles (and preventDefaults) link clicks
  // first in the normal phase.
  document.addEventListener(
    'click',
    (event) => {
      if (event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element).closest<HTMLAnchorElement>('a[data-autoplay]');
      if (!link) return;
      try {
        sessionStorage.setItem(KEY, new URL(link.href).pathname);
      } catch {
        // storage unavailable: the flow just waits for Play
      }
    },
    true,
  );
}

/** Whether this page was opened by an autoplay link (asks only once). */
export function takeAutoplay(): boolean {
  try {
    const path = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    return path === location.pathname;
  } catch {
    return false;
  }
}
