/*
 * Every page: it loads without a single console error, says what it is, and
 * history (back / forward through view transitions) lands where it should.
 */
import { expect, test, type Page } from '@playwright/test';
import { at } from './site';
import { DEFAULT_SCENARIO, flowPath, scenarios } from './data';

test.use({ viewport: { width: 1440, height: 900 } });

/** Collects console errors, failed requests and uncaught exceptions. */
function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') {
      errors.push(`console.${message.type()}: ${message.text()}`);
    }
  });
  page.on('requestfailed', (request) => errors.push(`requestfailed: ${request.url()}`));
  page.on('response', (response) => {
    if (response.status() >= 400) errors.push(`${response.status()}: ${response.url()}`);
  });
  return errors;
}

for (const scenario of scenarios) {
  const path = flowPath(scenario.id);
  test(`page ${path || 'index'} loads cleanly`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(path);
    await expect(page).toHaveTitle(`${scenario.name} — Request flow — Ecommerce API`);
    await expect(page.locator('h1')).toHaveText('How a request moves through the Ecommerce API');
    await expect(page.locator('.stage[data-ready]')).toHaveCount(1);
    await expect(page.locator('.sidebar-item[aria-current="page"]')).toHaveAttribute('data-key', scenario.id);
    await expect(page.locator('.endpoint code')).toHaveText(scenario.path);
    await expect(page.locator('html')).toHaveAttribute('data-current', scenario.id);
    // play a little, so the player's code runs too
    await page.locator('.play').click();
    await expect(page.locator('.packet')).toHaveCount(1);
    await page.waitForTimeout(200);
    expect(errors).toEqual([]);
  });
}

test('page reference/ loads cleanly', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('reference/');
  await expect(page).toHaveTitle('API reference — Ecommerce API');
  await expect(page.locator('h1')).toHaveText('Ecommerce API reference');
  await page.locator('.endpoint-card').last().scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  expect(errors).toEqual([]);
});

test('the 404 page', async ({ page }) => {
  const errors = watchErrors(page);
  const response = await page.goto('no-such-page/');
  expect(response?.status()).toBe(404);
  await expect(page).toHaveTitle('Page not found — Ecommerce API');
  await expect(page.locator('h1')).toHaveText('There is no page here');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
  // only the page's own 404 is an error (over HTTP/2 the console logs it as
  // "404 ()", since there is no status text)
  expect(errors.filter((e) => !/no-such-page/.test(e) && !/status of 404 \((Not Found)?\)/.test(e))).toEqual([]);

  await page.getByRole('link', { name: 'API reference →' }).click();
  await expect(page).toHaveURL(at('reference/'));
  await page.goBack();
  await page.getByRole('link', { name: 'See how a request moves →' }).click();
  await expect(page).toHaveURL(at(''));
  await expect(page.locator('.stage')).toBeVisible();
});

test('back and forward through client-side navigation', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('');
  await page.evaluate(() => ((window as any).__marker = 1));

  const expectFlow = async (id: string) => {
    const scenario = scenarios.find((s) => s.id === id)!;
    await expect(page).toHaveURL(at(flowPath(id)));
    await expect(page.locator('.endpoint code')).toHaveText(scenario.path);
    await expect(page).toHaveTitle(new RegExp(`^${scenario.name} — `));
    await expect(page.locator('.sidebar-item[aria-current="page"]')).toHaveAttribute('data-key', id);
    await expect(page.locator('.tab[aria-current="page"]')).toHaveText('Request flow');
    await expect(page.locator('.stage')).toHaveCount(1);
    await expect(page.locator('.stage[data-ready]')).toHaveCount(1);
  };
  const expectReference = async (hash = '') => {
    await expect(page).toHaveURL(new RegExp(`/reference/${hash}$`));
    await expect(page.locator('.tab[aria-current="page"]')).toHaveText('API reference');
    await expect(page.locator('.stage')).toHaveCount(0);
    if (hash) {
      await expect(page.locator(hash)).toBeInViewport();
      await expect(page.locator('.sidebar-item[aria-current="page"]')).toHaveAttribute('data-key', hash.slice(1));
    } else {
      await expect(page.locator('.sidebar-item[aria-current]')).toHaveCount(0);
    }
  };

  await page.locator('.sidebar-item[data-key="login"]').click();
  await expectFlow('login');
  await page.locator('.sidebar-item[data-key="add-to-cart"]').click();
  await expectFlow('add-to-cart');
  await page.getByRole('link', { name: 'API reference' }).click();
  await expectReference();
  await page.locator('.sidebar-item[data-key="get-orders"]').click();
  await expectReference('#get-orders');

  await page.goBack();
  await expectReference();
  await page.goBack();
  await expectFlow('add-to-cart');
  await page.goBack();
  await expectFlow('login');
  await page.goBack();
  await expectFlow(DEFAULT_SCENARIO);
  // going back never autoplays
  await expect(page.locator('.play')).toHaveText('Play');

  await page.goForward();
  await expectFlow('login');
  await page.goForward();
  await expectFlow('add-to-cart');
  await page.goForward();
  await expectReference();
  await page.goForward();
  await expectReference('#get-orders');

  // all of it without one full page load
  expect(await page.evaluate(() => (window as any).__marker)).toBe(1);
  expect(errors).toEqual([]);
});
