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

test('opens on placing an order and plays it', async ({ page }) => {
  const errors = errorsOf(page);
  await page.goto('');
  await expect(heading(page)).toHaveText('POST /orders');
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect(stage(page)).toHaveAttribute('data-step', '1', { timeout: 6000 });
  expect(errors).toEqual([]);
});

test('switching endpoints is instant, needs no network, and deep-links', async ({ page }) => {
  await page.goto('');
  await page.waitForLoadState('networkidle');
  const requests: string[] = [];
  // (Chrome re-checks the favicon on a hash navigation; that's not the page)
  page.on('request', (r) => !r.url().endsWith('favicon.svg') && requests.push(r.url()));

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
  await expect(page.locator('.caption')).toContainText('Step 1 of');

  // jump to the last step: the error status is shown
  await page.getByRole('button', { name: /^Step \d+$/ }).last().click();
  await expect(page.locator('.caption .status')).toHaveText(/^4\d\d /);
});

test('keyboard: Space plays and pauses, arrows step', async ({ page }) => {
  await page.goto('#count-users');
  await page.getByRole('button', { name: 'Pause' }).waitFor();
  await page.locator('body').focus();
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
  const before = Number(await stage(page).getAttribute('data-step'));
  await page.keyboard.press('ArrowRight');
  await expect(stage(page)).toHaveAttribute('data-step', String(before + 1));
  await page.keyboard.press('ArrowLeft');
  await expect(stage(page)).toHaveAttribute('data-step', String(before));
});

test('narrow screens get a notice that can be dismissed', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 700 });
  await page.goto('');
  const show = page.getByRole('button', { name: 'Show anyway' });
  await expect(show).toBeVisible();
  await expect(stage(page)).toBeHidden();
  await show.click();
  await expect(stage(page)).toBeVisible();
});
