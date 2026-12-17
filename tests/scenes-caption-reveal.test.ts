import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { renderScenesHtml } from '../src/modules/advertisements/scenes-engine';
import { builtIn } from '../src/modules/advertisements/scene-theme';
import type { ScenesProject } from '../src/modules/advertisements/scenes.schema';

/**
 * Nothing in the caption appears before the voice says it.
 *
 * A caption line is drawn whole from its first word, so every word after the first is early by
 * however long the clause takes, and on the sky ad that meant the subtitle carried "700" seconds
 * before the narrator said it (Ali, 17 Dec: the numbers are not aligned with the narration). The
 * rule is the same one the board numbers follow: a word shows when its time arrives, and the span
 * keeps its space so the line cannot reflow mid-clause.
 */
const width = 1280;
const height = 720;
const plan = (): ScenesProject => ({
    version: 'scenes.v1', language: 'ar', direction: 'rtl', topic: 'الطول الموجي', theme: builtIn('dark'),
    scenes: [{
        id: 'c', section: 'القصة', start: 0, end: 6,
        narration: 'الضوء الأحمر طوله الموجي حوالي 700 نانومتر',
        words: [['الضوء', 0, .5], ['الأحمر', .5, 1.0], ['طوله', 1.0, 1.5], ['الموجي', 1.5, 2.0], ['حوالي', 2.0, 2.5], ['700', 2.5, 3.0], ['نانومتر', 3.0, 4.0]],
        components: [{ kind: 'kinetic', props: { size: 84, words: [{ text: 'الضوء', at: 0 }] } }],
    }],
});

let browser: Browser;
beforeAll(async () => { browser = await chromium.launch({ args: ['--no-sandbox'] }); }, 30_000);
afterAll(async () => { await browser?.close(); });

const visibleWords = async (page: Awaited<ReturnType<Browser['newPage']>>, at: number): Promise<string[]> =>
    page.evaluate((time) => {
        (window as unknown as { __seek: (t: number) => void }).__seek(time);
        const spans = Array.from(document.querySelectorAll('.caps .pill span'));
        return spans.filter((s) => (s as HTMLElement).style.visibility !== 'hidden').map((s) => (s.textContent || '').trim());
    }, at);

describe('caption reveal in Chromium', () => {
    it('does not show a word before its own time', async () => {
        const page = await browser.newPage({ viewport: { width, height } });
        try {
            await page.setContent(renderScenesHtml(plan(), { width, height }));
            await page.evaluate(() => document.fonts.ready.then(() => true));
            await page.waitForFunction(() => (window as unknown as { __ready: boolean }).__ready === true, null, { timeout: 3000 });
            // At 2.2s the voice has reached "حوالي": "700" is still unsaid and must not be on screen.
            const early = await visibleWords(page, 2.2);
            expect(early).toContain('حوالي');
            expect(early).not.toContain('700');
            expect(early).not.toContain('نانومتر');
            // Once it is said, it is there.
            const after = await visibleWords(page, 2.7);
            expect(after).toContain('700');
            expect(after).not.toContain('نانومتر');
        } finally { await page.close(); }
    });
});
