/* Moving around: client-side navigation, tabs, links, history, small screens. */
import { expect, test, type Page } from '@playwright/test';
import { at } from './site';

/** A marker on window survives client-side navigation, not a page load. */
const mark = (page: Page) => page.evaluate(() => ((window as any).__marker = 1));
const marked = (page: Page) => page.evaluate(() => (window as any).__marker === 1);

test.describe('navigation', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('tabs switch pages without reloading', async ({ page }) => {
    await page.goto('');
    await mark(page);
    const tabs = page.locator('.tabs');
    await expect(tabs.locator('[aria-current="page"]')).toHaveText('Request flow');

    await tabs.getByRole('link', { name: 'API reference' }).click();
    await expect(page).toHaveURL(at('reference/'));
    await expect(page).toHaveTitle('API reference — Ecommerce API');
    await expect(tabs.locator('[aria-current="page"]')).toHaveText('API reference');
    await expect(page.locator('.tab-indicator')).toHaveCount(1);
    expect(await marked(page)).toBe(true);

    await tabs.getByRole('link', { name: 'Request flow' }).click();
    await expect(page).toHaveURL(at(''));
    await expect(tabs.locator('[aria-current="page"]')).toHaveText('Request flow');
    expect(await marked(page)).toBe(true);
  });

  test('sidebar opens an operation; "Request flow" returns to it', async ({ page }) => {
    await page.goto('');
    await mark(page);
    await page.locator('.sidebar').getByRole('link', { name: /Log in/ }).click();
    await expect(page).toHaveURL(at('login/'));
    await expect(page.locator('.endpoint code')).toHaveText('/auth/login');
    await expect(page.locator('.sidebar-item[aria-current="page"]')).toContainText('Log in');

    await page.getByRole('link', { name: 'API reference' }).click();
    await expect(page).toHaveURL(/reference/);
    await page.getByRole('link', { name: 'Request flow' }).click();
    await expect(page).toHaveURL(at('login/'));
    expect(await marked(page)).toBe(true);
  });

  test('reference anchors, "Watch the flow" and the back button', async ({ page }) => {
    await page.goto('reference/');
    await mark(page);
    await page.locator('.sidebar').getByRole('link', { name: /Create a user/ }).click();
    await expect(page).toHaveURL(/#post-users$/);
    await expect(page.locator('#post-users')).toBeInViewport();
    await expect(page.locator('.endpoint-card:target')).toHaveAttribute('id', 'post-users');
    await expect(page.locator('.sidebar-item[aria-current="page"]')).toHaveAttribute('data-key', 'post-users');

    await page.locator('#post-users').getByRole('link', { name: 'Watch the flow →' }).click();
    await expect(page).toHaveURL(at('register/'));
    await expect(page.locator('.endpoint code')).toHaveText('/users');

    await page.goBack();
    await expect(page).toHaveURL(/#post-users$/);
    await expect(page.locator('#post-users')).toBeInViewport();
    expect(await marked(page)).toBe(true);
  });

  test('"/" focuses the filter, which narrows the list', async ({ page }) => {
    await page.goto('');
    await page.keyboard.press('/');
    const search = page.locator('.sidebar-search');
    await expect(search).toBeFocused();
    const all = await page.locator('.sidebar-item').count();
    await search.fill('cart');
    const shown = page.locator('.sidebar-item:visible');
    const texts = await shown.evaluateAll((items) =>
      items.map((item) => (item as HTMLElement).dataset.text ?? ''),
    );
    expect(texts.length).toBeGreaterThan(0);
    expect(texts.length).toBeLessThan(all);
    for (const text of texts) expect(text).toContain('cart');

    await search.press('Escape');
    await expect(page.locator('.sidebar-item:visible')).toHaveCount(all);
  });

  test('no script errors on any page', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
    await page.goto('');
    await page.getByRole('link', { name: 'API reference' }).click();
    await page.goto('hello/');
    await page.locator('.play').click();
    await page.waitForTimeout(500);
    expect(errors).toEqual([]);
  });
});

test.describe('small screens', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the flow shows a notice; the reference does not', async ({ page }) => {
    await page.goto('');
    await expect(page.locator('.notice')).toBeVisible();
    await expect(page.locator('.stage')).toBeHidden();

    await page.getByRole('link', { name: 'Read the API reference' }).click();
    await expect(page).toHaveURL(/reference/);
    await expect(page.locator('.notice')).toHaveCount(0);

    await page.goto('');
    await page.getByRole('button', { name: 'Continue anyway' }).click();
    await expect(page.locator('.stage')).toBeVisible();
    // remembered for the session, also across client-side navigation
    await page.locator('.sidebar').getByRole('link', { name: /Log in/ }).click();
    await expect(page).toHaveURL(/login/);
    await expect(page.locator('.stage')).toBeVisible();
  });
});
