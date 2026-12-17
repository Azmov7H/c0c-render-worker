import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { renderScenesHtml } from '../src/modules/advertisements/scenes-engine';
import { builtIn } from '../src/modules/advertisements/scene-theme';
import type { ScenesProject } from '../src/modules/advertisements/scenes.schema';

/**
 * A stated number is drawn at its value, from the moment it appears.
 *
 * It used to count up from zero over 1.4s. On 17 Dec a delivered film showed 326, then 428, while
 * the narration said "seven hundred" (Ali: the numbers are not aligned with the narration). That is
 * not a timing wobble: it is a wrong number on screen in an explainer. The rule is that the digits
 * arrive and hold, and any motion belongs to their arrival - never to the value.
 */
const width = 1280;
const height = 720;
const plan = (): ScenesProject => ({
    version: 'scenes.v1', language: 'ar', direction: 'rtl', topic: 'الطول الموجي', theme: builtIn('dark'),
    scenes: [{
        id: 'q', section: 'القصة', start: 0, end: 5,
        narration: 'الضوء الأحمر طوله الموجي حوالي 700 نانومتر',
        words: [['الضوء', 0, .4], ['الأحمر', .4, .8], ['طوله', .8, 1.2], ['الموجي', 1.2, 1.6], ['حوالي', 1.6, 2.0], ['700', 2.0, 2.4]],
        components: [{ kind: 'board', props: { relation: 'quantity', value: 700, unit: 'نانومتر', noun: 'الطول الموجي', at: 1 } }],
    }],
});

let browser: Browser;
beforeAll(async () => { browser = await chromium.launch({ args: ['--no-sandbox'] }); }, 30_000);
afterAll(async () => { await browser?.close(); });

describe('a board quantity in Chromium', () => {
    it('shows its value at every moment of its scene, never an interpolated one', async () => {
        const page = await browser.newPage({ viewport: { width, height } });
        try {
            await page.setContent(renderScenesHtml(plan(), { width, height }));
            await page.evaluate(() => document.fonts.ready.then(() => true));
            await page.waitForFunction(() => (window as unknown as { __ready: boolean }).__ready === true, null, { timeout: 3000 });
            const seen: Array<{ t: number; text: string }> = [];
            for (const t of [1.02, 1.15, 1.4, 1.9, 2.2, 2.9]) {
                const text = await page.evaluate((time) => {
                    (window as unknown as { __seek: (t: number) => void }).__seek(time);
                    const value = document.querySelector('.brd-num span');
                    return value ? (value.textContent || '').trim() : '';
                }, t);
                seen.push({ t, text });
            }
            // Every sample is the stated value, including the first frames after its cue: a count-up
            // would read 0 at 1.02 and something short of 700 for the next second and a half.
            expect(seen.map((s) => s.text)).toEqual(['700', '700', '700', '700', '700', '700']);
        } finally { await page.close(); }
    });
});
