/*
 * The layout rules the site promises, at real window sizes:
 *  - from 900px wide the flow page fits the window: no page scroll;
 *  - the diagram and the caption keep their size through every step;
 *  - the page frame (header, tabs, sidebar, content) is identical on both
 *    pages, so nothing jumps when you switch;
 *  - nothing ever scrolls sideways.
 */
import { expect, test, type Page } from '@playwright/test';

// Common browser viewports (window minus the browser's own toolbars).
const SIZES = [
  [2560, 1440],
  [1920, 950],
  [1536, 730],
  [1440, 790],
  [1366, 657],
  [1280, 690],
  [1280, 600],
  [1199, 800],
  [1024, 650],
  [900, 700],
] as const;

// short and long captions, guarded and public, many and few outcomes
const OPERATIONS = ['', 'login/', 'register/', 'hello/'];

const box = (page: Page, selector: string) =>
  page.locator(selector).first().evaluate((node) => {
    const r = node.getBoundingClientRect();
    return { top: Math.round(r.top), left: Math.round(r.left), width: Math.round(r.width), height: Math.round(r.height) };
  });

const pageSize = (page: Page) =>
  page.evaluate(() => ({
    height: document.documentElement.scrollHeight,
    width: document.documentElement.scrollWidth,
  }));

for (const [width, height] of SIZES) {
  test.describe(`${width}x${height}`, () => {
    test.use({ viewport: { width, height } });

    for (const operation of OPERATIONS) {
      test(`flow ${operation || 'index'} fits and holds still`, async ({ page }) => {
        await page.goto(operation);
        const dots = page.locator('.step-dot');
        const diagram = await box(page, '.diagram');
        const caption = await box(page, '.caption');

        // walk every step of every outcome
        const outcomes = page.locator('.variant');
        for (let v = 0; v < (await outcomes.count()); v++) {
          await outcomes.nth(v).click();
          for (let i = 0; i < (await dots.count()); i++) {
            await dots.nth(i).click();
            expect(await box(page, '.diagram'), `diagram at outcome ${v} step ${i + 1}`).toEqual(diagram);
            expect(await box(page, '.caption'), `caption at outcome ${v} step ${i + 1}`).toEqual(caption);
          }
        }

        const size = await pageSize(page);
        expect(size.height, 'page scrolls').toBeLessThanOrEqual(height);
        expect(size.width, 'page scrolls sideways').toBeLessThanOrEqual(width);
        const controls = await box(page, '.controls');
        expect(controls.top + controls.height).toBeLessThanOrEqual(height);
      });
    }

    test('the frame is identical on both pages', async ({ page }) => {
      const frame = async () => ({
        header: await box(page, '.top'),
        heading: await box(page, '.top h1'),
        tabs: await box(page, '.tabs'),
        search: await box(page, '.sidebar-search'),
        content: await box(page, 'main'),
      });
      await page.goto('');
      const flow = await frame();
      await page.getByRole('link', { name: 'API reference' }).click();
      await expect(page).toHaveURL(/\/reference\/$/);
      const reference = await frame();
      // the heading text differs; its position may not
      expect({ ...reference, heading: { ...reference.heading, width: 0 } }).toEqual({
        ...flow,
        heading: { ...flow.heading, width: 0 },
        content: { ...flow.content, height: reference.content.height },
      });
      const size = await pageSize(page);
      expect(size.width, 'reference scrolls sideways').toBeLessThanOrEqual(width);
    });
  });
}
