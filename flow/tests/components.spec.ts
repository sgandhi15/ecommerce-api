/*
 * Each component on its own: the sidebar, the page tabs, the small-screen
 * notice and the reference page's endpoint cards.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { at } from './site';
import { DEFAULT_SCENARIO, flowPath, operations, scenarios } from './data';

test.use({ viewport: { width: 1440, height: 900 } });

const ready = (page: Page) => expect(page.locator('.stage[data-ready]')).toHaveCount(1);

/** A keyboard focus ring is drawn (base.css :focus-visible). */
async function expectFocusRing(locator: Locator) {
  await expect(locator).toBeFocused();
  await expect(locator).toHaveCSS('outline-style', 'solid');
  expect(parseFloat(await locator.evaluate((node) => getComputedStyle(node).outlineWidth))).toBeGreaterThan(0);
}

/** Text that is cut off: wider or taller than its box. */
const clipped = (page: Page, selector: string) =>
  page.locator(selector).evaluateAll((nodes) =>
    nodes
      .filter((node) => node.getClientRects().length > 0)
      .filter((node) => node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 1)
      .map((node) => `${node.className}: "${node.textContent?.trim()}" ${node.scrollWidth}>${node.clientWidth}`),
  );

test.describe('sidebar', () => {
  test('lists every flow, links to it and marks the current one', async ({ page }) => {
    await page.goto('');
    const items = page.locator('.sidebar .sidebar-item');
    await expect(items).toHaveCount(scenarios.length);
    for (const scenario of scenarios) {
      const item = page.locator(`.sidebar-item[data-key="${scenario.id}"]`);
      await expect(item).toHaveAttribute('href', new RegExp(`/${flowPath(scenario.id).replace(/\//g, '\\/')}$`));
      await expect(item.locator('.method')).toHaveText(scenario.method);
      await expect(item.locator('.sidebar-item-label')).toHaveText(scenario.name);
      // flow items start their flow when opened (lib/autoplay.ts)
      await expect(item).toHaveAttribute('data-autoplay', '');
    }
    await expect(page.locator('.sidebar-item[aria-current]')).toHaveCount(1);
    await expect(page.locator('.sidebar-item[aria-current="page"]')).toHaveAttribute('data-key', DEFAULT_SCENARIO);

    // the mark follows client-side navigation
    await page.locator('.sidebar-item[data-key="view-cart"]').click();
    await expect(page).toHaveURL(at('view-cart/'));
    await expect(page.locator('.sidebar-item[aria-current]')).toHaveCount(1);
    await expect(page.locator('.sidebar-item[aria-current="page"]')).toHaveAttribute('data-key', 'view-cart');
  });

  test('on the reference, items are anchors and never autoplay', async ({ page }) => {
    await page.goto('reference/');
    const items = page.locator('.sidebar .sidebar-item');
    await expect(items).toHaveCount(operations.length);
    await expect(page.locator('.sidebar-item[data-autoplay]')).toHaveCount(0);
    await expect(page.locator('.sidebar-item[aria-current]')).toHaveCount(0);
    for (const op of operations) {
      await expect(page.locator(`.sidebar-item[data-key="${op.id}"]`)).toHaveAttribute('href', `#${op.id}`);
    }
    // a direct link to an anchor marks its item
    await page.goto('reference/#get-cart');
    await expect(page.locator('.sidebar-item[aria-current="page"]')).toHaveAttribute('data-key', 'get-cart');
  });

  test('arrow keys move through the list, with a visible focus ring', async ({ page }) => {
    await page.goto('');
    await ready(page);
    const search = page.locator('.sidebar-search');
    await page.keyboard.press('/');
    await expect(search).toBeFocused();

    const triggers = page.locator('.sidebar-group-trigger');
    const firstItem = page.locator('.sidebar-item').first();
    await page.keyboard.press('ArrowDown');
    await expectFocusRing(triggers.first());
    await page.keyboard.press('ArrowDown');
    await expectFocusRing(firstItem);
    await page.keyboard.press('ArrowUp');
    await expect(triggers.first()).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(search).toBeFocused();

    // a closed group is skipped
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(triggers.first()).toHaveAttribute('aria-expanded', 'false');
    await expect(firstItem).toBeHidden();
    await page.keyboard.press('ArrowDown');
    await expect(triggers.nth(1)).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Enter');
    await expect(triggers.first()).toHaveAttribute('aria-expanded', 'true');
    await expect(firstItem).toBeVisible();

    // the focus ring is not clipped by the scrolling list
    await page.keyboard.press('ArrowDown');
    await expect(firstItem).toBeFocused();
    const room = await page.evaluate(() => {
      const list = document.querySelector('.sidebar-list')!.getBoundingClientRect();
      const item = document.activeElement!.getBoundingClientRect();
      const ring = 4; // 2px outline + 2px offset
      return {
        left: item.left - ring - list.left,
        right: list.right - (item.right + ring),
      };
    });
    expect(room.left).toBeGreaterThanOrEqual(0);
    expect(room.right).toBeGreaterThanOrEqual(0);

    // Enter on an item opens it (and plays it, as a click would)
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(at(flowPath(scenarios[0].id)));
    await expect(page.locator('.play')).toHaveText('Pause');
  });

  test('the filter: Enter opens the first match, Escape clears, no matches says so', async ({ page }) => {
    await page.goto('');
    await ready(page);
    const search = page.locator('.sidebar-search');
    const empty = page.locator('.sidebar-empty');
    await expect(empty).toBeHidden();

    await search.fill('zzzz');
    await expect(empty).toBeVisible();
    await expect(page.locator('.sidebar-item:visible')).toHaveCount(0);
    await expect(page.locator('.sidebar-group:visible')).toHaveCount(0);

    // words match in any order, across method, name and path
    await search.fill('/products delete');
    await expect(page.locator('.sidebar-item:visible')).toHaveText([/Delete a product/]);
    await search.fill('get /orders');
    await expect(page.locator('.sidebar-item:visible')).toHaveCount(2);

    await search.press('Escape');
    await expect(search).toHaveValue('');
    await expect(page.locator('.sidebar-item:visible')).toHaveCount(scenarios.length);

    // a filter opens closed groups that hold matches
    await page.locator('.sidebar-group-trigger', { hasText: 'Auth' }).click();
    await search.fill('log in');
    await expect(page.locator('.sidebar-item:visible')).toHaveCount(1);
    await search.press('Enter');
    await expect(page).toHaveURL(at('login/'));

    // the sidebar is kept across flow pages: so is its filter
    await expect(search).toHaveValue('log in');
  });

  for (const [width, height] of [
    [1280, 600],
    [1024, 700],
  ] as const) {
    test(`the current item is scrolled into view (${width}x${height})`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const last = scenarios.at(-1)!;
      await page.goto(flowPath(last.id));
      const current = page.locator('.sidebar-item[aria-current="page"]');
      await expect(current).toHaveAttribute('data-key', last.id);
      await expect(current).toBeInViewport({ ratio: 1 });
      // the list scrolled, not the page
      expect(await page.evaluate(() => [scrollX, scrollY])).toEqual([0, 0]);

      // and after client-side navigation back to the first
      await page.locator('.sidebar-item').first().click();
      await expect(page).toHaveURL(at(flowPath(scenarios[0].id)));
      await expect(page.locator('.sidebar-item').first()).toBeInViewport({ ratio: 1 });
    });
  }

  test('no item label is cut off', async ({ page }) => {
    for (const path of ['', 'reference/']) {
      await page.goto(path);
      await page.evaluate(() => document.fonts.ready);
      expect(await clipped(page, '.sidebar-item, .sidebar-item-label, .sidebar-group-trigger'), path).toEqual([]);
    }
  });
});

test.describe('tabs', () => {
  test('are navigation links: one marked current, reachable with Tab', async ({ page }) => {
    await page.goto('');
    const nav = page.getByRole('navigation', { name: 'Pages' });
    const links = nav.getByRole('link');
    await expect(links).toHaveText(['Request flow', 'API reference']);
    await expect(nav.locator('[aria-current]')).toHaveCount(1);
    await expect(links.first()).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('.tab-indicator')).toHaveCount(1);

    // first stops of the keyboard: the two tabs
    await page.keyboard.press('Tab');
    await expectFocusRing(links.first());
    await page.keyboard.press('Tab');
    await expectFocusRing(links.nth(1));
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(at('reference/'));
    await expect(nav.locator('[aria-current]')).toHaveCount(1);
    await expect(links.nth(1)).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('.tab-indicator')).toHaveCount(1);
    await expect(page.locator('.tab[aria-current] .tab-indicator')).toHaveCount(1);
    // the new page's tab takes over the focus
    await expectFocusRing(links.nth(1));
    await page.keyboard.press('Shift+Tab');
    await expect(links.first()).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(at(''));
    await expect(links.first()).toBeFocused();

    expect(await clipped(page, '.tab')).toEqual([]);
  });

  test('"Request flow" leads back to the last flow opened, also after a reload', async ({ page }) => {
    await page.goto('get-order/');
    await page.goto('reference/');
    const flowTab = page.locator('.tab[data-tab="flow"]');
    await expect(flowTab).toHaveAttribute('href', /\/get-order\/$/);
    await page.reload();
    await expect(flowTab).toHaveAttribute('href', /\/get-order\/$/);
    await flowTab.click();
    await expect(page).toHaveURL(at('get-order/'));
    await expect(page.locator('.endpoint code')).toHaveText('/orders/{id}');
  });
});

test('stage controls never cut off their text', async ({ page }) => {
  for (const [width, height] of [
    [900, 700],
    [1440, 900],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const scenario of scenarios) {
      await page.goto(flowPath(scenario.id));
      await page.evaluate(() => document.fonts.ready);
      const cut = await clipped(page, '.variant, .player button, .endpoint, .endpoint .method, .endpoint .access, .legend li, .step-dot');
      expect(cut, `${scenario.id} at ${width}px`).toEqual([]);
      // the outcome chips stay inside the stage
      const outside = await page.locator('.variant').evaluateAll((chips) => {
        const stage = document.querySelector('.stage')!.getBoundingClientRect();
        return chips.filter((chip) => chip.getBoundingClientRect().right > stage.right).map((chip) => chip.textContent!.trim());
      });
      expect(outside, `${scenario.id} at ${width}px`).toEqual([]);
    }
  }
});

test.describe('screen notice', () => {
  test('shows below 900px wide, not from 900px', async ({ page }) => {
    await page.setViewportSize({ width: 899, height: 800 });
    await page.goto('login/');
    await expect(page.locator('.notice')).toBeVisible();
    await expect(page.locator('.layout')).toBeHidden();

    await page.setViewportSize({ width: 900, height: 800 });
    await expect(page.locator('.notice')).toBeHidden();
    await expect(page.locator('.stage')).toBeVisible();
  });

  test('"Continue anyway" lasts for the session, also across reloads', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('');
    await expect(page.locator('.notice')).toBeVisible();
    expect(await clipped(page, '.notice-button')).toEqual([]);
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width, 'notice scrolls sideways').toBeLessThanOrEqual(360);

    // reachable by keyboard
    const button = page.getByRole('button', { name: 'Continue anyway' });
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.notice')).toBeHidden();
    await expect(page.locator('.stage')).toBeVisible();
    // focus is not dropped on the floor with the button
    await expect(page.locator('.play')).toBeFocused();

    await page.reload();
    await expect(page.locator('.notice')).toBeHidden();
    await expect(page.locator('.stage')).toBeVisible();
  });

  test('never shows on the reference', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('reference/');
    await expect(page.locator('.notice')).toHaveCount(0);
    await expect(page.locator('.endpoint-card').first()).toBeVisible();
  });
});

test.describe('reference: endpoint cards', () => {
  test('one card per operation in the Swagger document', async ({ page }) => {
    await page.goto('reference/');
    await expect(page.locator('.endpoint-card')).toHaveCount(operations.length);
    for (const op of operations) {
      const card = page.locator(`.endpoint-card#${op.id}`);
      await expect(card.locator('.http-line .method')).toHaveText(op.method);
      await expect(card.locator('.http-line code')).toHaveText(op.path);
      if (op.summary) await expect(card.locator(':scope > p').first()).toHaveText(op.summary);

      const flow = scenarios.find((s) => s.method === op.method && s.path === op.path);
      const watch = card.getByRole('link', { name: 'Watch the flow →' });
      if (flow) {
        await expect(watch).toHaveAttribute('href', new RegExp(`/${flowPath(flow.id).replace(/\//g, '\\/')}$`));
        await expect(watch).toHaveAttribute('data-autoplay', '');
      } else {
        await expect(watch).toHaveCount(0);
      }
      await expect(card.locator('.access')).toHaveCount(op.guarded ? 1 : 0);
      if (flow) expect(flow.guarded, `${op.id}: the flow and the document agree on the guard`).toBe(op.guarded);
    }
    expect(await clipped(page, '.http-line .method, .http-line .access, .http-line .link')).toEqual([]);
  });

  test('every "Watch the flow" opens the flow of that operation', async ({ page }) => {
    await page.goto('reference/');
    const hrefs = await page
      .locator('.endpoint-card .link[data-autoplay]')
      .evaluateAll((links) => links.map((link) => [link.closest('article')!.id, (link as HTMLAnchorElement).href]));
    expect(hrefs.length).toBe(scenarios.length);
    for (const [id, href] of hrefs) {
      const op = operations.find((o) => o.id === id)!;
      await page.goto(href);
      await expect(page.locator('.endpoint .method'), id).toHaveText(op.method);
      await expect(page.locator('.endpoint code'), id).toHaveText(op.path);
    }
  });

  test('cards hold their tables and examples without sideways scrolling', async ({ page }) => {
    for (const width of [1440, 1200, 900, 761, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('reference/');
      await page.evaluate(() => document.fonts.ready);
      const scrolling = await page
        .locator('.endpoint-card .table-scroll, .endpoint-card pre, .endpoint-card .http-line')
        .evaluateAll((nodes) =>
          nodes
            .filter((node) => node.scrollWidth > node.clientWidth + 1)
            .map((node) => `#${node.closest('article')!.id} ${node.className || node.tagName}`),
        );
      expect(scrolling, `${width}px`).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${width}px page`).toBeLessThanOrEqual(width);
    }
  });

  test('the authentication note links to the login card', async ({ page }) => {
    await page.goto('reference/');
    await page.locator('.ref-intro').getByRole('link', { name: 'POST /auth/login' }).click();
    await expect(page).toHaveURL(/#post-auth-login$/);
    await expect(page.locator('#post-auth-login')).toBeInViewport();
    await expect(page.locator('.sidebar-item[aria-current="page"]')).toHaveAttribute('data-key', 'post-auth-login');
  });
});
