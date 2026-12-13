/*
 * The diagram: every node and edge is drawn, its labels fit their shapes
 * (in the site's monospace face), and at every step of every outcome of
 * every operation the highlighted nodes are exactly the ones that step
 * touches.
 */
import { expect, test } from '@playwright/test';
import { boxes, bus, collections, containers, edges, packetNodes } from '../src/lib/diagram';
import { flowPath, scenarios } from './data';
import type { Step } from '../src/lib/scenarios';

test.use({ viewport: { width: 1440, height: 900 } });

const NODE_IDS = [...boxes.map((b) => b.id), ...collections.map((c) => c.id), 'bus'];

function touched(step: Step) {
  const nodes = new Set<string>();
  for (const packet of step.beats.flat()) for (const node of packetNodes(packet.route)) nodes.add(node);
  if (step.focus) nodes.add(step.focus);
  return nodes;
}

test('the diagram draws every node and edge', async ({ page }) => {
  await page.goto('');
  const svg = page.locator('svg.diagram');
  await expect(svg).toHaveAttribute('role', 'img');
  await expect(svg).toHaveAccessibleName(/System diagram/);
  const ids = await svg.locator('[data-node]').evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-node')));
  expect(ids.sort()).toEqual([...NODE_IDS].sort());
  await expect(svg.locator('[data-layer="edges"] .edge')).toHaveCount(edges.length + bus.taps.length);
  await expect(svg.locator('.edge.dashed')).toHaveCount(edges.filter((e) => e.dashed).length);
  await expect(svg.locator('.container')).toHaveCount(containers.length);
  for (const box of boxes) {
    await expect(svg.locator(`[data-node="${box.id}"] .node-label`)).toHaveText(box.label);
  }
});

test('every label fits inside its shape and the drawing', async ({ page }) => {
  await page.goto('');
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.fonts.check('600 17px OpenMono')), 'diagram font loaded').toBe(true);
  const problems = await page.locator('svg.diagram').evaluate((svg: SVGSVGElement) => {
    type Box = { x: number; y: number; width: number; height: number };
    const PAD = 6; // breathing room between a label and its outline
    const out: string[] = [];
    const bbox = (node: Element) => (node as SVGGraphicsElement).getBBox();
    const inside = (a: Box, b: Box, pad: number) =>
      a.x >= b.x + pad && a.y >= b.y + pad / 2 && a.x + a.width <= b.x + b.width - pad && a.y + a.height <= b.y + b.height - pad / 2;
    const overlaps = (a: Box, b: Box) =>
      a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    const view = svg.viewBox.baseVal;

    for (const text of svg.querySelectorAll('text')) {
      if (text.closest('[data-layer="traces"], [data-layer="packets"], [data-layer="measure"]')) continue;
      const box = bbox(text);
      const name = `"${text.textContent!.trim()}"`;
      if (!inside(box, view, 0)) out.push(`${name} leaves the drawing`);
      const node = text.closest('.node');
      if (node && !inside(box, bbox(node.querySelector('.shape')!), PAD)) out.push(`${name} overflows its node`);
      const zone = text.closest('.container');
      if (zone && !inside(box, bbox(zone.querySelector('rect')!), PAD)) out.push(`${name} overflows its container`);
      if (!node) {
        // free-standing labels (container titles, the bus name, the edge note) sit on no node
        for (const other of svg.querySelectorAll('.node .shape')) {
          if (overlaps(box, bbox(other))) out.push(`${name} overlaps node ${other.closest('[data-node]')!.getAttribute('data-node')}`);
        }
      }
    }
    return out;
  });
  expect(problems).toEqual([]);
});

test('every packet label of every flow fits the drawing', async ({ page }) => {
  // packets are pills sized to their label: the widest must still be readable
  // without covering more than a module's width
  await page.goto('');
  await page.evaluate(() => document.fonts.ready);
  const labels = [...new Set(scenarios.flatMap((s) => s.variants.flatMap((v) => v.steps.flatMap((st) => st.beats.flat().map((p) => p.label)))))];
  const widths = await page.locator('svg.diagram [data-layer="measure"]').evaluate((layer, labels) => {
    const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    text.setAttribute('class', 'packet-measure');
    const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    group.setAttribute('class', 'packet');
    group.append(text);
    layer.append(group);
    const out: Record<string, number> = {};
    for (const label of labels) {
      text.textContent = label;
      out[label] = Math.ceil(text.getComputedTextLength()) + 18;
    }
    group.remove();
    return out;
  }, labels);
  const tooWide = Object.entries(widths).filter(([, width]) => width > 300);
  expect(tooWide).toEqual([]);
});

for (const scenario of scenarios) {
  test(`highlights follow every step: ${scenario.id}`, async ({ page }) => {
    await page.goto(flowPath(scenario.id));
    await expect(page.locator('.stage[data-ready]')).toHaveCount(1);
    await expect(page.locator('.endpoint .method')).toHaveText(scenario.method);
    await expect(page.locator('.endpoint code')).toHaveText(scenario.path);
    await expect(page.locator('.variant')).toHaveCount(scenario.variants.length);
    await expect(page.locator('.endpoint .access')).toHaveCount(scenario.guarded ? 1 : 0);

    for (const [v, variant] of scenario.variants.entries()) {
      await page.locator('.variant').nth(v).click();
      await expect(page.locator('.variant').nth(v)).toHaveText(variant.label);
      await expect(page.locator('.variant input').nth(v)).toBeChecked();
      await expect(page.locator('.step-dot')).toHaveCount(variant.steps.length);

      const seen = new Set<string>();
      for (const [i, step] of variant.steps.entries()) {
        const where = `${variant.id} step ${i + 1}`;
        const active = touched(step);
        for (const node of active) expect(NODE_IDS, `${where}: unknown node ${node}`).toContain(node);

        await page.locator('.step-dot').nth(i).click();
        await expect(page.locator('.step-dot[aria-current="step"]'), where).toHaveText(String(i + 1));
        await expect(page.locator('.caption-stack > [data-shown] .caption-title'), where).toHaveText(step.title);
        const state = await page.locator('svg.diagram').evaluate((svg) => ({
          active: [...svg.querySelectorAll('[data-node][data-active]')].map((n) => n.getAttribute('data-node')!),
          seen: [...svg.querySelectorAll('[data-node][data-seen]')].map((n) => n.getAttribute('data-node')!),
        }));
        expect(state.active.sort(), `${where}: active nodes`).toEqual([...active].sort());
        expect(state.seen.sort(), `${where}: seen nodes`).toEqual([...seen].filter((n) => !active.has(n)).sort());
        for (const node of active) seen.add(node);
      }
    }
  });
}
