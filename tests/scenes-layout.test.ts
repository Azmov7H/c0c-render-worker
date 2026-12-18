import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { renderScenesHtml } from '../src/modules/advertisements/scenes-engine';
import { builtIn } from '../src/modules/advertisements/scene-theme';
import type { ScenesProject } from '../src/modules/advertisements/scenes.schema';

/**
 * The frame is the drawing.
 *
 * What Ali called a widget was a centred shape inside a rounded panel with empty ground around it. Three
 * things make the difference, and each one is measured here rather than described: the panel is gone, the
 * drawing spans the frame's width, and its mass sits off the centre.
 */
const width = 1280;
const height = 720;

const scene = (components: unknown[]): ScenesProject => ({
    version: 'scenes.v1', language: 'ar', direction: 'rtl', topic: 'الأهرامات', theme: builtIn('dark'),
    scenes: [{
        id: 'l', section: 'القصة', start: 0, end: 6,
        narration: 'وزن البلوكة اتنين ونص طن',
        words: [['وزن', 0, 0.4], ['البلوكة', 0.4, 0.9], ['اتنين', 0.9, 1.4], ['ونص', 1.4, 1.9], ['طن', 1.9, 2.4]],
        components,
    }],
}) as unknown as ScenesProject;

const figure = [{ kind: 'figure', props: { at: 0, parts: [{ part: 'pyramid', at: 0, x: 50, y: 58, scale: 1 }] } }];
const twoParts = [{ kind: 'figure', props: { at: 0, parts: [
    { part: 'planet', at: 0, x: 25, y: 58, scale: 1 },
    { part: 'stars', at: 1, x: 75, y: 58, scale: 0.9 },
] } }];
const board = [{ kind: 'board', props: { relation: 'quantity', at: 2, value: 2.5, unit: 'طن', noun: 'البلوكة' } }];

let browser: Browser;
beforeAll(async () => { browser = await chromium.launch({ args: ['--no-sandbox'] }); }, 30_000);
afterAll(async () => { await browser?.close(); });

const measure = async (components: unknown[]) => {
    const page = await browser.newPage({ viewport: { width, height } });
    try {
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.setContent(renderScenesHtml(scene(components), { width, height }));
        await page.evaluate(() => document.fonts.ready.then(() => true));
        await page.waitForFunction(() => (window as unknown as { __ready: boolean }).__ready === true, null, { timeout: 3000 });
        const out = await page.evaluate(() => {
            const frame = document.querySelector('.brd-map') as HTMLElement | null;
            const box = document.querySelector('.scene') as HTMLElement | null;
            if (!frame || !box) return null;
            const f = frame.getBoundingClientRect();
            const b = box.getBoundingClientRect();
            return {
                radius: getComputedStyle(frame).borderTopLeftRadius,
                shadow: getComputedStyle(frame).boxShadow,
                widthRatio: f.width / b.width,
                // Positive when the drawing's middle sits left of the scene's middle.
                offCentre: Math.round((b.left + b.width / 2) - (f.left + f.width / 2)),
            };
        });
        expect(errors).toEqual([]);
        return out;
    } finally {
        await page.close();
    }
};

describe('a drawn scene fills the frame instead of sitting in a panel', () => {
    it('draws the figure with no rounded panel around it', async () => {
        const m = await measure(figure);
        expect(m).not.toBeNull();
        // The panel is gone: no radius, no inner ring standing in for a card.
        expect(m!.radius).toBe('0px');
        expect(m!.shadow).toBe('none');
    });

    it('spans the frame\'s width and sits off the centre', async () => {
        const m = await measure(figure);
        expect(m!.widthRatio).toBeGreaterThan(0.95);
        expect(Math.abs(m!.offCentre)).toBeGreaterThan(8);
    });
});

describe('a part sits where its own x says, and nothing draws a label or an ornament', () => {
    it('draws both parts whole, inside the frame, in the order their x names', async () => {
        const page = await browser.newPage({ viewport: { width, height } });
        try {
            await page.setContent(renderScenesHtml(scene(twoParts), { width, height }));
            await page.evaluate(() => document.fonts.ready.then(() => true));
            await page.waitForFunction(() => (window as unknown as { __ready: boolean }).__ready === true, null, { timeout: 3000 });
            const boxes = await page.evaluate(() => {
                const picture = document.querySelector('.brd-map')!.getBoundingClientRect();
                return [...document.querySelectorAll('.brd-map svg > g')].map((g) => {
                    const r = g.getBoundingClientRect();
                    return { left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width), centre: Math.round(r.left + r.width / 2), pictureLeft: Math.round(picture.left), pictureRight: Math.round(picture.right) };
                });
            });
            expect(boxes).toHaveLength(2);
            // A part that names its x is drawn there, well clear of the edge. Drawn at the edge it came
            // out as a half-disc, which is what the cross-review saw: the box was inside the frame only
            // because the frame clipped it.
            const [left, right] = boxes;
            const frameWidth = left.pictureRight - left.pictureLeft;
            expect(left.centre).toBeGreaterThan(left.pictureLeft + frameWidth * 0.12);
            expect(right.centre).toBeLessThan(right.pictureRight - frameWidth * 0.12);
            expect(left.centre).toBeLessThan(left.pictureLeft + frameWidth * 0.45);
            expect(right.centre).toBeGreaterThan(right.pictureLeft + frameWidth * 0.55);
            expect(left.width).toBeGreaterThan(40);
        } finally {
            await page.close();
        }
    });

    it('draws a board with no ornament and no label row', async () => {
        const page = await browser.newPage({ viewport: { width, height } });
        try {
            await page.setContent(renderScenesHtml(scene(board), { width, height }));
            await page.evaluate(() => document.fonts.ready.then(() => true));
            await page.waitForFunction(() => (window as unknown as { __ready: boolean }).__ready === true, null, { timeout: 3000 });
            const counts = await page.evaluate(() => ({
                glyphs: document.querySelectorAll('.brd-glyph').length,
                visibleLabels: [...document.querySelectorAll('.brd-route-name')].filter((e) => (e as HTMLElement).offsetParent !== null).length,
            }));
            expect(counts.glyphs).toBe(0);
            expect(counts.visibleLabels).toBe(0);
        } finally {
            await page.close();
        }
    });
});
