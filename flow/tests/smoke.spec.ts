import { test, expect, type Page } from '@playwright/test';

/** Console errors and uncaught exceptions on the page. */
function errorsOf(page: Page) {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
}

const heading = (page: Page) => page.locator('main h2');
const stage = (page: Page) => page.locator('svg[data-step]');
const step = (page: Page, n: number) => page.getByRole('button', { name: `Step ${n}`, exact: true });

test.describe('desktop', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('opens on placing an order and plays it', async ({ page }) => {
    const errors = errorsOf(page);
    await page.goto('');
    await expect(heading(page)).toHaveText('POST /orders');
    await expect(stage(page)).toHaveAttribute('data-layout', 'wide');
    await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
    await expect(stage(page)).toHaveAttribute('data-step', '1', { timeout: 10000 });
    expect(errors).toEqual([]);
  });

  test('switching endpoints is instant, needs no network, and deep-links', async ({ page }) => {
    await page.goto('');
    await page.waitForLoadState('networkidle');
    const requests: string[] = [];
    // Not the page's own: Chrome re-checks the favicon on a hash navigation,
    // and on the live site Cloudflare's injected analytics beacon (/cdn-cgi/).
    page.on('request', (r) => !/favicon\.svg$|\/cdn-cgi\//.test(r.url()) && requests.push(r.url()));

    await page.getByRole('link', { name: /Log in/ }).click();
    await expect(heading(page)).toHaveText('POST /auth/login');
    await expect(page).toHaveURL(/#login$/);
    await expect(page.getByRole('link', { name: /Log in/ })).toHaveAttribute('aria-current', 'page');
    // a public route skips the guard
    await expect(page.locator('[data-node="guard"]')).toHaveAttribute('data-state', 'skipped');
    expect(requests).toEqual([]);

    await page.reload();
    await expect(heading(page)).toHaveText('POST /auth/login');
  });

  test('an outcome can be picked, starts over, and ends with its status', async ({ page }) => {
    await page.goto('#login');
    const failure = page.getByRole('radio').nth(1);
    await failure.click();
    await expect(failure).toHaveAttribute('aria-checked', 'true');
    await expect(page).toHaveURL(/#login\/.+/);
    await expect(page.locator('.player .count')).toHaveText(/^Step 1 of \d+$/);

    // jump to the last step: the error status is shown, and play becomes replay
    await page.getByRole('button', { name: /^Step \d+$/ }).last().click();
    await expect(page.locator('.caption .status')).toHaveText(/^4\d\d /);
    const replay = page.getByRole('button', { name: 'Replay' });
    await expect(replay).toBeVisible();
    await replay.click();
    await expect(stage(page)).toHaveAttribute('data-step', '0');
    await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  });

  test('the player is one button and a step track', async ({ page }) => {
    await page.goto('#count-users');
    const player = page.locator('.player');
    await expect(player.getByRole('button', { name: 'Pause' })).toBeVisible();
    // no restart, previous or next buttons any more
    await expect(page.getByRole('button', { name: /^(Restart|Previous step|Next step)$/ })).toHaveCount(0);
    await player.getByRole('button', { name: 'Pause' }).click();
    await step(page, 2).click();
    await expect(stage(page)).toHaveAttribute('data-step', '1');
    await expect(step(page, 2)).toHaveAttribute('aria-current', 'step');
    await expect(page.locator('.player .count')).toContainText('Step 2 of');
  });

  test('keyboard: Space plays and pauses, arrows step', async ({ page }) => {
    await page.goto('#count-users');
    await page.getByRole('button', { name: 'Pause' }).waitFor();
    await page.locator('body').focus();
    await page.keyboard.press('Space');
    await expect(page.getByRole('button', { name: /^(Play|Replay)$/ })).toBeVisible();
    await step(page, 1).click();
    await page.locator('body').focus();
    await page.keyboard.press('ArrowRight');
    await expect(stage(page)).toHaveAttribute('data-step', '1');
    await page.keyboard.press('ArrowLeft');
    await expect(stage(page)).toHaveAttribute('data-step', '0');
  });

  test('no text below 11px, no sideways scroll', async ({ page }) => {
    await page.goto('#place-order');
    await expect(stage(page)).toBeVisible();
    expect(await smallText(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  });
});

test.describe('between laptop and desktop', () => {
  test.use({ viewport: { width: 1024, height: 768 } });

  test('the sidebar becomes a drawer; the diagram stays wide', async ({ page }) => {
    await page.goto('#place-order');
    await expect(stage(page)).toHaveAttribute('data-layout', 'wide');
    await expect(page.locator('.side-wrap')).toBeHidden();
    await page.getByRole('button', { name: /Change endpoint/ }).click();
    const drawer = page.getByRole('dialog', { name: 'Endpoints' });
    await expect(drawer).toBeVisible();
    await drawer.getByRole('link', { name: /Count products/ }).click();
    await expect(drawer).toBeHidden();
    await expect(heading(page)).toHaveText('GET /products/count');
  });
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('a portrait diagram of just this endpoint, with the caption docked', async ({ page }) => {
    const errors = errorsOf(page);
    await page.goto('#login');
    await expect(stage(page)).toHaveAttribute('data-layout', 'tall');
    await expect(stage(page)).toBeVisible();
    // only what login touches: no orders module, no guard (public route)
    await expect(page.locator('[data-node="orders"]')).toHaveCount(0);
    await expect(page.locator('[data-node="guard"]')).toHaveCount(0);
    await expect(page.locator('[data-node="auth"]')).toHaveCount(1);

    // the callout and the player are on screen without scrolling
    for (const el of [page.locator('.caption h3'), page.locator('.player .play')]) {
      const box = (await el.boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(844);
    }
    expect(errors).toEqual([]);
  });

  test('the endpoint picker opens a full-screen list', async ({ page }) => {
    await page.goto('');
    await page.getByRole('button', { name: /Change endpoint/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Endpoints' });
    await expect(sheet).toBeVisible();
    await sheet.getByRole('link', { name: /Add to cart/ }).click();
    await expect(sheet).toBeHidden();
    await expect(page).toHaveURL(/#add-to-cart$/);
    await expect(page.locator('.picker')).toContainText('/cart/items');
    await expect(page.locator('[data-node="carts"]')).toHaveCount(1);
  });

  test('swiping the caption steps', async ({ page }) => {
    await page.goto('#place-order');
    await page.getByRole('button', { name: 'Pause' }).click();
    await step(page, 1).click();
    const box = (await page.locator('.caption').boundingBox())!;
    const y = box.y + box.height / 2;
    await swipe(page, box.x + box.width - 20, box.x + 20, y);
    await expect(stage(page)).toHaveAttribute('data-step', '1');
    await swipe(page, box.x + 20, box.x + box.width - 20, y);
    await expect(stage(page)).toHaveAttribute('data-step', '0');
  });

  test('busiest endpoint fits: no text below 11px, no sideways scroll', async ({ page }) => {
    await page.goto('#place-order');
    await expect(stage(page)).toBeVisible();
    expect(await smallText(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  });
});

/** Visible text rendered under 11px, HTML and diagram alike (diagram text is scaled). */
function smallText(page: Page) {
  return page.evaluate(() => {
    const out: string[] = [];
    const svg = document.querySelector('svg[data-step]') as SVGSVGElement;
    const k = svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
    for (const el of document.querySelectorAll<HTMLElement | SVGElement>('body *')) {
      if (!el.getClientRects().length) continue;
      if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim())) continue;
      const px = parseFloat(getComputedStyle(el).fontSize) * (el.closest('svg[data-step]') ? k : 1);
      if (px < 10.95) out.push(`${el.textContent!.trim().slice(0, 30)} (${px.toFixed(1)}px)`);
    }
    return out;
  });
}

/** A one-finger horizontal swipe, as pointer events. */
async function swipe(page: Page, x0: number, x1: number, y: number) {
  await page.locator('.caption').dispatchEvent('pointerdown', { pointerId: 7, pointerType: 'touch', clientX: x0, clientY: y });
  await page.locator('.caption').dispatchEvent('pointerup', { pointerId: 7, pointerType: 'touch', clientX: x1, clientY: y });
}
