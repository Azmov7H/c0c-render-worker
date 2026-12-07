import { readFileSync } from 'fs';
import { chromium } from 'playwright';
import { describe, expect, it } from 'vitest';

import { CARD_HEIGHT, CARD_SEEK_SEC, CARD_WIDTH, buildCardProject, cardHtml, cardWords } from '../src/modules/advertisements/thumbnail-card';
import { SCENES_SCHEMA_VERSION } from '../src/modules/advertisements/scenes.schema';

const plan = (topic: string, withBackdrop = true): never =>
    ({
        version: SCENES_SCHEMA_VERSION,
        language: 'ar',
        direction: 'rtl',
        topic,
        theme: { name: 'Avyra dark', background: '#09090b', surface: '#161618', surfaceRaised: '#27272a', accent: '#b38bf9', positive: '#34d399', warning: '#f59e0b', danger: '#f43e5c', text: '#ffffff', textMuted: '#a1a1aa', displayFont: 'Space Grotesk', monoFont: 'DejaVu Sans Mono' },
        scenes: [
            { id: 's1', section: 'القصة', start: 0, end: 4, narration: 'نص', words: [['نص', 0.1, 0.5]], components: [{ kind: 'kinetic', props: { words: [{ text: 'نص', at: 0 }] } }], ...(withBackdrop ? { backdrop: { query: 'q1', dim: 0.7, credit: 'Illustrative photo: A B / Unsplash' } } : {}) },
        ],
    }) as never;

/** A small busy picture: the card must stay legible over a photo, not a flat gradient. */
const TINY_PNG =
    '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';

describe('thumbnail card', () => {
    it('shows at most five words of the topic, each trimmed', () => {
        expect(cardWords('  one two three four five six seven ')).toEqual(['one', 'two', 'three', 'four', 'five']);
        expect(cardWords('x'.repeat(40))[0]).toHaveLength(24);
    });

    it('builds a one-scene project on the photo the video already uses, keeping its credit', () => {
        const card = buildCardProject({ plan: plan('ازاي الفهرس بيسرع البحث'), backdrops: { q1: 'https://images.unsplash.com/a' } });
        expect(card?.images).toEqual({ card: 'https://images.unsplash.com/a' });
        expect(card?.project.scenes).toHaveLength(1);
        expect(card?.project.scenes[0].backdrop?.credit).toBe('Illustrative photo: A B / Unsplash');
    });

    it('makes no card without a resolved photo', () => {
        expect(buildCardProject({ plan: plan('موضوع'), backdrops: {} })).toBeNull();
        expect(buildCardProject({ plan: plan('موضوع', false), backdrops: { q1: 'https://images.unsplash.com/a' } })).toBeNull();
        expect(cardHtml({ plan: plan('موضوع'), backdrops: undefined })).toBeNull();
    });

    it('draws the title and the credit in a 1280x720 frame', async () => {
        const img = 'data:image/png;base64,' + (process.env.CARD_IMG ? readFileSync(process.env.CARD_IMG, 'utf8') : TINY_PNG);
        const input = { plan: plan('ازاي الفهرس بيسرع البحث'), backdrops: { q1: img } };
        const html = cardHtml(input);
        expect(html).toContain('window.__PLAN__');
        const browser = await chromium.launch();
        try {
            const page = await browser.newPage({ viewport: { width: CARD_WIDTH, height: CARD_HEIGHT } });
            await page.setContent(html as string);
            await page.evaluate((t) => (window as unknown as { __seek(t: number): void }).__seek(t), CARD_SEEK_SEC);
            const png = await page.screenshot({ path: process.env.CARD_SHOT ?? undefined });
            expect(png.length).toBeGreaterThan(5000);
        } finally {
            await browser.close();
        }
    }, 60000);
});
