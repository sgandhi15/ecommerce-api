/*
 * The flow player's controls in detail: button states, keys, the end of a
 * flow, reduced motion, and what happens to players across client-side
 * navigation.
 */
import { expect, test, type Page } from '@playwright/test';
import { at } from './site';
import { flowPath, scenarios } from './data';

test.use({ viewport: { width: 1440, height: 900 } });

const ready = (page: Page) => expect(page.locator('.stage[data-ready]')).toHaveCount(1);
const button = (page: Page, name: string) => page.getByRole('toolbar', { name: 'Playback' }).getByRole('button', { name });
const current = (page: Page) => page.locator('.step-dot[aria-current="step"]');
const packetAt = (page: Page) => page.locator('.packet').first().getAttribute('transform');

test('button states follow the step', async ({ page }) => {
  await page.goto('hello/'); // two steps
  await ready(page);
  const restart = button(page, 'Restart');
  const previous = button(page, 'Previous step');
  const next = button(page, 'Next step');
  const play = page.locator('.play');

  await expect(play).toHaveAccessibleName('Play');
  await expect(restart).toHaveAttribute('aria-disabled', 'true');
  await expect(previous).toHaveAttribute('aria-disabled', 'true');
  await expect(next).toHaveAttribute('aria-disabled', 'false');

  // a disabled control does nothing (force: Playwright won't click aria-disabled)
  await restart.click({ force: true });
  await previous.click({ force: true });
  await expect(current(page)).toHaveCount(0);

  await next.click();
  await expect(current(page)).toHaveText('1');
  await expect(restart).toHaveAttribute('aria-disabled', 'false');
  await expect(previous).toHaveAttribute('aria-disabled', 'false');
  await next.click();
  await expect(current(page)).toHaveText('2');
  await expect(next).toHaveAttribute('aria-disabled', 'true');
  await next.click({ force: true }); // past the end: stays
  await expect(current(page)).toHaveText('2');

  await previous.click();
  await expect(current(page)).toHaveText('1');
  await previous.click(); // before the first: back to the start
  await expect(current(page)).toHaveCount(0);
  await expect(previous).toHaveAttribute('aria-disabled', 'true');
});

test('the end of a flow: Replay starts it over', async ({ page }) => {
  await page.goto('hello/');
  await ready(page);
  const play = page.locator('.play');
  await play.click();
  await expect(play).toHaveAccessibleName('Pause');
  // plays through both steps on its own
  await expect(play).toHaveAccessibleName('Replay', { timeout: 15_000 });
  await expect(current(page)).toHaveText('2');
  await expect(page.locator('.step-dot[data-done]')).toHaveCount(1);
  await expect(page.locator('.packet')).toHaveCount(0);
  await expect(page.locator('[data-node="client"]')).toHaveAttribute('data-active', '');

  await play.click();
  await expect(current(page)).toHaveText('1');
  await expect(play).toHaveAccessibleName('Pause');
  await expect(page.locator('.step-dot[data-done]')).toHaveCount(0);
});

test('the caption and its announcement follow the step', async ({ page }) => {
  const scenario = scenarios.find((s) => s.id === 'login')!;
  const steps = scenario.variants[0].steps;
  await page.goto('login/');
  await ready(page);
  const shown = page.locator('.caption-stack > [data-shown]');
  const live = page.locator('.caption [aria-live="polite"]');
  await expect(shown).toHaveCount(1);
  await expect(shown.locator('.caption-title')).toHaveText(scenario.name);
  await expect(live).toHaveText('');

  await page.locator('.step-dot').nth(2).click();
  await expect(shown).toHaveCount(1);
  await expect(shown.locator('.caption-title')).toHaveText(steps[2].title);
  await expect(live).toHaveText(`Step 3 of ${steps.length}: ${steps[2].title}. ${steps[2].text}`);

  // another outcome: its own steps
  const other = scenario.variants[1];
  await page.locator('.variant', { hasText: other.label }).click();
  await expect(page.locator('.step-dot')).toHaveCount(other.steps.length);
  await expect(page.locator('.variant input:checked')).toHaveValue('1');
  await expect(shown.locator('.caption-title')).toHaveText(other.steps[0].title);
});

test('keys: Space and arrows, but not while a control or the filter has focus', async ({ page }) => {
  await page.goto('');
  await ready(page);
  const play = page.locator('.play');

  // typing in the filter does not drive the player
  await page.locator('.sidebar-search').focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.type(' ');
  await expect(current(page)).toHaveCount(0);
  await expect(play).toHaveAccessibleName('Play');

  // Space on a focused step dot presses that dot - and only that
  await page.locator('.step-dot').nth(1).focus();
  await page.keyboard.press(' ');
  await expect(current(page)).toHaveText('2');
  await expect(page.locator('.packet')).not.toHaveCount(0);
  const before = await packetAt(page);
  await page.waitForTimeout(300);
  expect(await packetAt(page), 'Space also paused the player').not.toBe(before);

  // the outcome radios keep their own arrow keys
  await page.locator('.variant input').first().focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.variant input:checked')).toHaveValue('1');
  await expect(play).toHaveAccessibleName('Pause');

  // from the page itself, the keys drive the player
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.getByRole('button', { name: 'Restart' }).click();
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('ArrowRight');
  await expect(current(page)).toHaveText('1');
  await page.keyboard.press('ArrowRight');
  await expect(current(page)).toHaveText('2');
  await page.keyboard.press('ArrowLeft');
  await expect(current(page)).toHaveText('1');
  await page.keyboard.press(' ');
  // Space during a step pauses or resumes it, it never restarts it
  await expect(current(page)).toHaveText('1');
});

test('the playback toolbar is reachable by keyboard, with focus rings', async ({ page }) => {
  await page.goto('hello/');
  await ready(page);
  const play = page.locator('.play');
  await play.focus();
  await page.keyboard.press('Enter');
  await expect(play).toHaveAccessibleName('Pause');
  await page.keyboard.press('Shift+Tab');
  const previous = button(page, 'Previous step');
  await expect(previous).toBeFocused();
  await expect(previous).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(button(page, 'Next step')).toBeFocused();
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('packets do not travel, they appear halfway and hold still', async ({ page }) => {
    await page.goto('');
    await ready(page);
    await page.locator('.play').click();
    await expect(page.locator('.packet')).toHaveCount(1);
    const first = await packetAt(page);
    await page.waitForTimeout(300);
    expect(await packetAt(page)).toBe(first);
    await expect(page.locator('.packet').first()).not.toHaveAttribute('opacity', /.*/);
    // and the flow still moves on: steps advance on their own
    await expect(current(page)).toHaveText('2', { timeout: 10_000 });
  });

  test('nothing in the diagram pulses or marches', async ({ page }) => {
    // a step where a node works without a packet arriving (data-working)
    const scenario = scenarios.find((s) => s.variants[0].steps.some((step) => step.focus && !step.beats.length))!;
    const i = scenario.variants[0].steps.findIndex((step) => step.focus && !step.beats.length);
    const looping = () =>
      page.evaluate(() =>
        document
          .getAnimations()
          .filter((a) => a.playState === 'running' && (a.effect?.getComputedTiming().iterations ?? 0) > 1)
          .map((a) => (a as CSSAnimation).animationName ?? 'animation'),
      );
    await page.goto(flowPath(scenario.id));
    await ready(page);
    await page.locator('.step-dot').nth(i).click();
    await expect(page.locator('[data-working]')).toHaveCount(1);
    expect(await looping()).toEqual([]);

    await page.locator('.step-dot').nth(i + 1).click();
    await expect(page.locator('.trace[data-live]').first()).toBeAttached();
    await expect(page.locator('.trace[data-live]').first()).toHaveCSS('animation-name', 'none');
    expect(await looping()).toEqual([]);
  });
});

/*
 * The router swaps the page without reloading it. The old page's player must
 * be gone with it: no second key handler, no animation loop left running.
 */
test('client-side navigation leaves exactly one player', async ({ page }) => {
  await page.addInitScript(() => {
    const keydown = new Set<unknown>();
    const add = window.addEventListener.bind(window);
    const remove = window.removeEventListener.bind(window);
    window.addEventListener = ((type: string, fn: unknown, options?: unknown) => {
      if (type === 'keydown') keydown.add(fn);
      return add(type, fn as EventListener, options as AddEventListenerOptions);
    }) as typeof window.addEventListener;
    window.removeEventListener = ((type: string, fn: unknown, options?: unknown) => {
      if (type === 'keydown') keydown.delete(fn);
      return remove(type, fn as EventListener, options as EventListenerOptions);
    }) as typeof window.removeEventListener;

    // animation-frame callbacks run per frame, grouped by frame time
    const frames = new Map<number, number>();
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) =>
      raf((now) => {
        frames.set(now, (frames.get(now) ?? 0) + 1);
        callback(now);
      });
    Object.assign(window, {
      __keydown: () => keydown.size,
      __framesReset: () => frames.clear(),
      __maxPerFrame: () => Math.max(0, ...frames.values()),
    });
  });

  await page.goto('');
  await ready(page);
  const handlers = () => page.evaluate(() => (window as any).__keydown() as number);
  const baseline = await handlers();

  for (const id of ['login', 'register', 'hello', 'place-order']) {
    await page.locator(`.sidebar-item[data-key="${id}"]`).click();
    await expect(page.locator('.endpoint code')).toHaveText(scenarios.find((s) => s.id === id)!.path);
    await ready(page);
  }
  await expect(page).toHaveURL(at(''));
  await expect(page.locator('.stage')).toHaveCount(1);
  await expect(page.locator('svg.diagram')).toHaveCount(1);
  expect(await handlers(), 'key handlers left behind').toBe(baseline);

  // one key press moves one player one step
  await page.getByRole('button', { name: 'Restart' }).click();
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('ArrowRight');
  await expect(current(page)).toHaveText('1');
  await page.keyboard.press('ArrowRight');
  await expect(current(page)).toHaveText('2');

  // at most one animation loop is left running
  await page.getByRole('button', { name: 'Restart' }).click();
  await page.evaluate(() => (window as any).__framesReset());
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => (window as any).__maxPerFrame() as number)).toBeLessThanOrEqual(1);
});
