import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { renderScenesHtml } from '../src/modules/advertisements/scenes-engine';
import { builtIn } from '../src/modules/advertisements/scene-theme';
import { figurePartFootprint, type ScenesProject } from '../src/modules/advertisements/scenes.schema';

/**
 * n parts at the computed size can be placed without exceeding the overlap allowance.
 *
 * A flat 0.8 for every part made a two-part figure impossible to place: two boxes of 64 units of a
 * 100-unit frame overlap by at least 28, and the repair forbids more than a quarter of the smaller
 * box. This measures the drawn boxes, not the arithmetic: the same three compositions are rendered
 * and their boxes compared.
 */
const width = 1280;
const height = 720;
const plan = (centres: Array<{ x: number; y: number }>): ScenesProject => ({
    version: 'scenes.v1', language: 'ar', direction: 'rtl', topic: 'بناء الهرم', theme: builtIn('dark'),
    scenes: [{
        id: 'f', section: 'القصة', start: 0, end: 6,
        narration: 'الهرم فيه حوالي مليونين وتلاتمية ألف بلوكة',
        words: [['الهرم', 0, .5], ['فيه', .5, 1], ['حوالي', 1, 1.5], ['مليونين', 1.5, 2], ['بلوكة', 2, 3]],
        components: [{
            kind: 'figure',
            props: { at: 0, justify: 'الهرم فيه حوالي مليونين بلوكة', parts: centres.map((c, i) => ({ part: 'person', x: c.x, y: c.y, scale: 1, at: i })) },
        }],
    }],
} as unknown as ScenesProject);

let browser: Browser;
beforeAll(async () => { browser = await chromium.launch({ args: ['--no-sandbox'] }); }, 30_000);
afterAll(async () => { await browser?.close(); });

const boxes = async (page: Awaited<ReturnType<Browser['newPage']>>) =>
    page.evaluate(() => {
        // The groups that carry a placement transform are the parts; each one's own bbox is what was
        // drawn, in the frame's user units.
        // The groups carrying a scale() are the parts. Screen-space boxes, so the placement transform
        // is in the numbers rather than applied afterwards by hand.
        const groups = Array.from(document.querySelectorAll('.scene svg g[transform]')).filter((g) => (g.getAttribute('transform') || '').indexOf('scale(') >= 0);
        return groups.map((g) => {
            const box = (g as SVGGraphicsElement).getBoundingClientRect();
            return { left: box.left, top: box.top, w: box.width, h: box.height, right: box.right, bottom: box.bottom };
        });
    });

describe('multi-part figure placement in Chromium', () => {
    it.each([
        [1, [{ x: 50, y: 50 }]],
        [2, [{ x: 28, y: 50 }, { x: 72, y: 50 }]],
        [3, [{ x: 25, y: 50 }, { x: 50, y: 50 }, { x: 75, y: 50 }]],
    ])('draws %i part(s) with no more than a quarter of the smaller box overlapping', async (n, centres) => {
        const page = await browser.newPage({ viewport: { width, height } });
        try {
            await page.setContent(renderScenesHtml(plan(centres as Array<{ x: number; y: number }>), { width, height }));
            await page.evaluate(() => document.fonts.ready.then(() => true));
            await page.waitForFunction(() => (window as unknown as { __ready: boolean }).__ready === true, null, { timeout: 3000 });
            await page.evaluate(() => (window as unknown as { __seek: (t: number) => void }).__seek(3.0));
            const drawn = await boxes(page);
            expect(drawn.length).toBe(n);
            // The footprint the page used is the per-count one.
            expect(figurePartFootprint(n)).toBeCloseTo(0.8 / Math.sqrt(n), 6);
            for (let i = 0; i < drawn.length; i += 1) {
                for (let j = i + 1; j < drawn.length; j += 1) {
                    const a = drawn[i]; const b = drawn[j];
                    const overlapW = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
                    const overlapH = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
                    const smaller = Math.min(a.w * a.h, b.w * b.h);
                    expect(smaller).toBeGreaterThan(0);
                    expect((overlapW * overlapH) / smaller).toBeLessThanOrEqual(0.25);
                }
            }
        } finally { await page.close(); }
    });
});
