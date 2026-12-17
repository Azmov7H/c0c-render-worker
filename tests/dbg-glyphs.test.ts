import { chromium } from 'playwright';
import { describe, expect, it } from 'vitest';
import { renderScenesHtml } from '../src/modules/advertisements/scenes-engine';
import { builtIn } from '../src/modules/advertisements/scene-theme';

const PARTS = ['flag', 'person', 'city', 'atom', 'mushroom', 'reactor', 'planet', 'stars', 'book', 'pin', 'chart', 'arrow'];

describe('part artwork audit', () => {
    it('draws every part name the prompt offers', async () => {
        const browser = await chromium.launch({ args: ['--no-sandbox'] });
        const rows: Array<{ part: string; w: number; h: number }> = [];
        for (const part of PARTS) {
            const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
            const plan = {
                version: 'scenes.v1', language: 'ar', direction: 'rtl', topic: 'بناء الهرم', theme: builtIn('dark'),
                scenes: [{ id: 'f', section: 'القصة', start: 0, end: 6, narration: 'ا ب ج',
                    words: [['ا', 0, .5], ['ب', .5, 1], ['ج', 1, 2]],
                    components: [{ kind: 'figure', props: { at: 0, justify: 'ا ب ج', parts: [{ part, x: 50, y: 50, scale: 1, at: 0 }] } }] }],
            } as never;
            await page.setContent(renderScenesHtml(plan as never, { width: 1280, height: 720 }));
            await page.waitForFunction(() => (window as unknown as { __ready: boolean }).__ready === true, null, { timeout: 3000 });
            await page.evaluate(() => (window as unknown as { __seek: (t: number) => void }).__seek(3));
            const box = await page.evaluate(() => {
                const g = Array.from(document.querySelectorAll('.scene svg g[transform]')).filter((n) => (n.getAttribute('transform') || '').indexOf('scale(') >= 0)[0];
                if (!g) return { w: 0, h: 0 };
                const r = (g as SVGGraphicsElement).getBoundingClientRect();
                return { w: Math.round(r.width), h: Math.round(r.height) };
            });
            rows.push({ part, ...box });
            await page.close();
        }
        console.log('GLYPHAUDIT ' + JSON.stringify(rows));
        expect(rows.filter((r) => r.w === 0 || r.h === 0)).toEqual([]);
        await browser.close();
    }, 60_000);
});
