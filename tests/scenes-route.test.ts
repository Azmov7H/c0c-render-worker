import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { renderScenesHtml } from '../src/modules/advertisements/scenes-engine';
import { builtIn } from '../src/modules/advertisements/scene-theme';
import type { ScenesProject } from '../src/modules/advertisements/scenes.schema';

/**
 * The route: the relation that had no drawing.
 *
 * "البلوكات دي بتتسحب على منحازر" names no noun the figure palette knows and no number a board can
 * hold, so the scene arrived empty and refused the film twice. What it does carry is movement along a
 * path. This checks the drawing exists, that it runs at scene scale rather than sitting in a plate,
 * and that the marks arrive one beat at a time instead of all at once.
 */
const width = 1280;
const height = 720;
const plan = (): ScenesProject => ({
    version: 'scenes.v1', language: 'ar', direction: 'rtl', topic: 'الأهرامات', theme: builtIn('dark'),
    scenes: [{
        id: 'r', section: 'القصة', start: 0, end: 6,
        narration: 'وكانت البلوكات دي بتتسحب على منحازر خشبية',
        words: [['وكانت', 0, 0.4], ['البلوكات', 0.4, 0.9], ['دي', 0.9, 1.2], ['بتتسحب', 1.2, 1.8], ['على', 1.8, 2.1], ['منحازر', 2.1, 2.7]],
        // `at` is a word index, not a second: the engine maps it onto the word's own time.
        components: [{ kind: 'route', props: { at: 1, label: 'البلوكات', items: 5, direction: 'up' } }],
    }],
});

let browser: Browser;
beforeAll(async () => { browser = await chromium.launch({ args: ['--no-sandbox'] }); }, 30_000);
afterAll(async () => { await browser?.close(); });

describe('a route in Chromium', () => {
    it('draws a path at scene scale with its marks arriving one beat at a time', async () => {
        const page = await browser.newPage({ viewport: { width, height } });
        // A page error inside a draw call leaves an empty frame that no assertion below would name.
        const pageErrors: string[] = [];
        page.on('pageerror', (error) => pageErrors.push(error.message));
        try {
            await page.setContent(renderScenesHtml(plan(), { width, height }));
            await page.evaluate(() => document.fonts.ready.then(() => true));
            await page.waitForFunction(() => (window as unknown as { __ready: boolean }).__ready === true, null, { timeout: 3000 });
            const frame = await page.evaluate(() => {
                const el = document.querySelector('.brd-route') as HTMLElement | null;
                if (!el) return null;
                const r = el.getBoundingClientRect();
                return { width: Math.round(r.width), height: Math.round(r.height) };
            });
            expect(frame).not.toBeNull();
            // Scene scale: the drawing is most of the frame's width, not a plate in the middle of it.
            expect(frame!.width).toBeGreaterThan(width * 0.6);
            const opacity = async (t: number) =>
                page.evaluate((time) => {
                    const seek = (window as unknown as { __seek: (t: number) => void }).__seek;
                    seek(time);
                    // One group per mark: the block, its sledge and its rope arrive together.
                    return Array.from(document.querySelectorAll('.brd-route svg > g')).map((el) => Number(getComputedStyle(el as Element).opacity));
                }, t);
            const atCue = await opacity(0.6);
            const later = await opacity(3.2);
            // The first mark is on screen at its cue, and the last is not yet: the picture moves while
            // the voice says the sentence, instead of arriving once and holding.
            expect(atCue[0]).toBeGreaterThan(0.5);
            expect(atCue[atCue.length - 1]).toBeLessThan(0.5);
            expect(later[later.length - 1]).toBeGreaterThan(0.5);
            expect(pageErrors).toEqual([]);
        } finally {
            await page.close();
        }
    });
});
