import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { renderScenesHtml } from '../src/modules/advertisements/scenes-engine';
import { builtIn } from '../src/modules/advertisements/scene-theme';
import type { ScenesProject } from '../src/modules/advertisements/scenes.schema';

const width = 1280;
const height = 720;
const plan = (effect: string): ScenesProject => ({
    version: 'scenes.v1', language: 'ar', direction: 'rtl', topic: 'السبب والنتيجة', theme: builtIn('dark'),
    scenes: [{
        id: 'cause', section: 'ما حدث', start: 0, end: 5,
        narration: 'حدث عطل ثم ظهرت النتيجة',
        words: [['حدث', 0, .4], ['عطل', .4, .8], ['ثم', .8, 1.2], ['ظهرت', 1.2, 1.7], ['النتيجة', 1.7, 2.1]],
        components: [{ kind: 'board', props: { relation: 'cause', at: 1, cause: 'تعطلت المحطة', effect } }],
    }],
});

let browser: Browser;
beforeAll(async () => { browser = await chromium.launch({ args: ['--no-sandbox'] }); }, 30_000);
afterAll(async () => { await browser?.close(); });

describe('cause board in Chromium', () => {
    it.each([['توقفت الكهرباء', true], ['ارتفعت الحرارة', false]])('becomes ready and draws %s', async (effect, withGlyph) => {
        const page = await browser.newPage({ viewport: { width, height } });
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(error.message));
        try {
            await page.setContent(renderScenesHtml(plan(effect), { width, height }));
            await page.evaluate(() => document.fonts.ready.then(() => true));
            expect(errors).toEqual([]);
            await page.waitForFunction(() => (window as unknown as { __ready: boolean }).__ready === true, null, { timeout: 3000 });
            const frame = await page.evaluate(() => {
                (window as unknown as { __seek: (t: number) => void }).__seek(3.4);
                const effectNode = document.querySelector('.brd-node.effect');
                const box = effectNode?.getBoundingClientRect();
                const glyph = effectNode?.querySelector('.brd-glyph');
                const arrow = document.querySelector('.brd-arrow path');
                return { text: effectNode?.textContent, opacity: effectNode ? Number(getComputedStyle(effectNode).opacity) : 0,
                    width: box?.width ?? 0, height: box?.height ?? 0,
                    glyph: glyph ? { opacity: Number(getComputedStyle(glyph).opacity), width: glyph.getBoundingClientRect().width } : null,
                    arrowOffset: Number(arrow?.getAttribute('stroke-dashoffset') ?? 110) };
            });
            expect(errors).toEqual([]);
            expect(frame.text).toBe(effect);
            expect(frame.opacity).toBeGreaterThan(.9);
            expect(frame.width).toBeGreaterThan(0);
            expect(frame.height).toBeGreaterThan(0);
            expect(frame.arrowOffset).toBeLessThan(1);
            if (withGlyph) {
                expect(frame.glyph?.opacity).toBeGreaterThan(.9);
                expect(frame.glyph?.width).toBeGreaterThan(0);
            } else expect(frame.glyph).toBeNull();
            if (process.env.SCENES_QA_SCREENSHOTS) {
                await page.screenshot({ path: `${process.env.SCENES_QA_SCREENSHOTS}/cause-board-${withGlyph ? 'glyph' : 'plain'}.png` });
            }
        } finally { await page.close(); }
    });
});

describe('a full scenes headline next to a long mark', () => {
    it.each([[1280, 720], [1920, 1080], [576, 1024]])('keeps all words in two lines with room for the mark at %sx%s', async (w, h) => {
        const page = await browser.newPage({ viewport: { width: w, height: h } });
        const headline = Array.from({ length: w === 576 ? 4 : 6 }, () => 'WWWWWWWW').join(' ');
        try {
            await page.setContent(renderScenesHtml({ ...plan('ارتفعت الحرارة'), topic: headline },
                { width: w, height: h, mark: 'WWWWWWWWWWWWWWWWWWWWWWWWWWWW' }));
            await page.waitForFunction(() => (window as unknown as { __ready: boolean }).__ready === true);
            const fitted = await page.evaluate(() => {
                const topic = document.querySelector<HTMLElement>('.topic')!;
                const mark = document.getElementById('channel-mark')!;
                const section = document.querySelector('.sect')!;
                const range = document.createRange();
                range.selectNodeContents(topic);
                const r = Array.from(range.getClientRects());
                const left = Math.min(...r.map((box) => box.left));
                const right = Math.max(...r.map((box) => box.right));
                const bottom = Math.max(...r.map((box) => box.bottom));
                return {text:topic.textContent, lines:new Set(r.map((box) => box.y)).size,
                    font:parseFloat(getComputedStyle(topic).fontSize), overflow:getComputedStyle(topic).overflow,
                    gap:mark.getBoundingClientRect().left - right,
                    sectionGap:section.getBoundingClientRect().top - bottom };
            });
            expect(fitted.text).toBe(headline);
            expect(fitted.lines).toBeLessThanOrEqual(2);
            expect(fitted.overflow).toBe('visible');
            expect(fitted.gap).toBeGreaterThan(0);
            // The scene counter is gone from the picture (Ali, 17 Dec: a delivered film must not carry a
            // scene index), so the header no longer reserves a lane for it. Nothing replaces that check:
            // the title's own room against the mark is what the rest of this test measures.
            expect(fitted.sectionGap).toBeGreaterThan(0);
            if (w === 576) {
                expect(fitted.lines).toBe(2);
                expect(fitted.font).toBeLessThan(24);
            }
        } finally { await page.close(); }
    });
});
