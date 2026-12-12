/* The player: play / pause, stepping, keys, outcomes. */
import { expect, test } from '@playwright/test';
import { at } from './site';

test.use({ viewport: { width: 1440, height: 900 } });

test('play, pause and resume', async ({ page }) => {
  await page.goto('');
  const play = page.locator('.play');
  await expect(play).toHaveText('Play');
  await play.click();
  await expect(play).toHaveText('Pause');
  await expect(page.locator('.step-dot[aria-current="step"]')).toHaveText('1');
  await expect(page.locator('.packet')).toHaveCount(1);

  await play.click();
  await expect(play).toHaveText('Play');
  const at = await page.locator('.packet').getAttribute('transform');
  await page.waitForTimeout(400);
  expect(await page.locator('.packet').getAttribute('transform'), 'paused packet moved').toBe(at);

  await page.keyboard.press(' ');
  await expect(play).toHaveText('Pause');
});

test('steps: dots, arrows, restart', async ({ page }) => {
  await page.goto('');
  const current = page.locator('.step-dot[aria-current="step"]');
  await page.locator('.step-dot').nth(4).click();
  await expect(current).toHaveText('5');
  await expect(page.locator('.step-dot[data-done]')).toHaveCount(4);
  await expect(page.locator('.caption-stack > [data-shown] .caption-title')).toHaveText(
    await page.locator('.step-dot').nth(4).getAttribute('title') ?? '',
  );

  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('ArrowRight');
  await expect(current).toHaveText('6');
  await page.keyboard.press('ArrowLeft');
  await expect(current).toHaveText('5');

  await page.getByRole('button', { name: 'Restart' }).click();
  await expect(current).toHaveCount(0);
  await expect(page.locator('.caption-stack > [data-shown] .caption-title')).toHaveText('Place an order');
});

test('choosing an outcome plays it', async ({ page }) => {
  await page.goto('');
  await page.locator('.variant', { hasText: 'Cart is empty' }).click();
  await expect(page.locator('.play')).toHaveText('Pause');
  const dots = page.locator('.step-dot');
  expect(await dots.count()).toBeLessThan(12);
  await dots.last().click();
  await expect(page.locator('.packet[data-kind="err"]')).toHaveCount(1);
});

test('a finished flow offers Replay', async ({ page }) => {
  await page.goto('hello/');
  await page.locator('.step-dot').last().click();
  await expect(page.locator('.play')).toHaveText('Replay', { timeout: 10_000 });
});

test('autoplay: from the sidebar and "Watch the flow", not on direct loads', async ({ page }) => {
  const play = page.locator('.play');

  // opening a link directly (or refreshing) waits for Play
  await page.goto('');
  await expect(play).toHaveText('Play');

  // picking an operation in the sidebar starts it
  await page.locator('.sidebar').getByRole('link', { name: /Log in/ }).click();
  await expect(page).toHaveURL(at('login/'));
  await expect(play).toHaveText('Pause');

  // so does "Watch the flow" on the reference
  await page.getByRole('link', { name: 'API reference' }).click();
  await page.locator('#post-users').getByRole('link', { name: 'Watch the flow →' }).click();
  await expect(page).toHaveURL(at('register/'));
  await expect(play).toHaveText('Pause');

  // going back does not
  await page.goBack();
  await page.goBack();
  await expect(page).toHaveURL(at('login/'));
  await expect(play).toHaveText('Play');

  await page.reload();
  await expect(play).toHaveText('Play');
});

/*
 * On a slow connection the page is visible (and clickable) before its
 * JavaScript has loaded. Those clicks must not be lost.
 */
test.describe('clicks before the scripts have loaded', () => {
  // Only the player's own code (the Svelte runtime and the component) is
  // slow: the page and its small scripts are already there, as on a slow
  // connection where those come first.
  test.beforeEach(async ({ page }) => {
    await page.route(
      (url) => /\/_astro\/(client|FlowPlayer)\.[\w-]+\.js$/.test(url.pathname),
      async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        await route.continue();
      },
    );
  });

  test('a "What if…" outcome', async ({ page }) => {
    await page.goto('');
    await expect(page.locator('.stage[data-ready]')).toHaveCount(0); // really early
    await page.locator('.variant', { hasText: 'Cart is empty' }).click();
    await expect(page.locator('.play')).toHaveText('Pause', { timeout: 10_000 });
    await expect(page.locator('.variant:has(:checked)')).toHaveText('Cart is empty');
  });

  test('Play', async ({ page }) => {
    await page.goto('');
    await expect(page.locator('.stage[data-ready]')).toHaveCount(0);
    await page.locator('.play').click();
    await expect(page.locator('.play')).toHaveText('Pause', { timeout: 10_000 });
  });

  test('a sidebar link still autoplays', async ({ page }) => {
    await page.goto('');
    await expect(page.locator('.stage[data-ready]')).toHaveCount(0);
    await page.locator('.sidebar').getByRole('link', { name: /Log in/ }).click();
    await expect(page).toHaveURL(at('login/'));
    await expect(page.locator('.play')).toHaveText('Pause', { timeout: 10_000 });
  });
});

test('a sidebar click while the current page is still loading autoplays the next one', async ({ page }) => {
  // The page you leave finishes loading its player after the click but
  // before the next page has arrived: it must not take the autoplay note.
  let slowNext = false;
  await page.route(
    (url) => /\/_astro\/(client|FlowPlayer)\.[\w-]+\.js$/.test(url.pathname),
    async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 400));
      await route.continue();
    },
  );
  await page.route(
    (url) => url.pathname.endsWith('/login/'),
    async (route) => {
      if (slowNext) await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue();
    },
  );
  await page.goto('');
  await expect(page.locator('.stage[data-ready]')).toHaveCount(0);
  slowNext = true;
  await page.locator('.sidebar').getByRole('link', { name: /Log in/ }).click();
  await expect(page.locator('.stage[data-ready]')).toHaveCount(1); // the old page is ready first
  await expect(page).toHaveURL(at('login/'), { timeout: 10_000 });
  await expect(page.locator('.endpoint code')).toHaveText('/auth/login');
  await expect(page.locator('.play')).toHaveText('Pause', { timeout: 10_000 });
});
