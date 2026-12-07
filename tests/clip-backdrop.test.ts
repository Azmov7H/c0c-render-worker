// A stock clip can play behind a scene instead of its still photo. The photo stays underneath, so
// a clip that never loads costs the frame nothing, and the plan can only point at the one host the
// platform stores clips on.
import { chromium } from 'playwright';
import { describe, expect, it } from 'vitest';

import { renderScenesHtml } from '../src/modules/advertisements/scenes-engine';
import { SCENES_SCHEMA_VERSION, isClipUrl, validateScenesProject } from '../src/modules/advertisements/scenes.schema';

const theme = {
    name: 'Avyra dark',
    background: '#09090b',
    surface: '#161618',
    surfaceRaised: '#27272a',
    accent: '#b38bf9',
    positive: '#34d399',
    warning: '#f59e0b',
    danger: '#f43e5c',
    text: '#ffffff',
    textMuted: '#a1a1aa',
    displayFont: 'Space Grotesk',
    monoFont: 'DejaVu Sans Mono',
};

const plan = (backdrop: Record<string, unknown>) => ({
    version: SCENES_SCHEMA_VERSION,
    language: 'ar' as const,
    direction: 'rtl' as const,
    topic: 'مقطع',
    theme,
    scenes: [
        {
            id: 's1',
            section: 'القصة',
            start: 0,
            end: 4,
            narration: 'مقطع',
            words: [['مقطع', 0.1, 0.6]],
            components: [{ kind: 'kinetic', props: { words: [{ text: 'مقطع', at: 0 }] } }],
            backdrop,
        },
    ],
});

describe('clip backdrop', () => {
    it('accepts only an https clip on the stock host', () => {
        expect(isClipUrl('https://cdn.pixabay.com/video/2024/01/01/1-2_large.mp4')).toBe(true);
        expect(isClipUrl('https://res.cloudinary.com/demo/video/upload/stock-1.mp4')).toBe(true);
        expect(isClipUrl('http://cdn.pixabay.com/video/1.mp4')).toBe(false);
        expect(isClipUrl('https://evil.example/1.mp4')).toBe(false);
        expect(isClipUrl('https://cdn.pixabay.com.evil.example/1.mp4')).toBe(false);
        expect(isClipUrl('not a url')).toBe(false);
    });

    it('is part of a scene backdrop, and refuses a clip from anywhere else', () => {
        const ok = validateScenesProject(plan({ query: 'q', dim: 0.7, clipUrl: 'https://res.cloudinary.com/demo/video/upload/stock-1.mp4' }));
        expect(ok.ok).toBe(true);
        const bad = validateScenesProject(plan({ query: 'q', dim: 0.7, clipUrl: 'https://evil.example/1.mp4' }));
        expect(bad.ok).toBe(false);
    });

    it('draws the clip over the photo and reports when a seek has settled', async () => {
        const parsed = validateScenesProject(
            plan({ query: 'q', dim: 0.7, clipUrl: 'https://res.cloudinary.com/demo/video/upload/stock-1.mp4' })
        );
        if (!parsed.ok) throw new Error(parsed.errors.join('; '));
        const html = renderScenesHtml(parsed.project, {
            width: 720,
            height: 1280,
            images: { q: 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="#334"/></svg>') },
        });
        const browser = await chromium.launch();
        try {
            const page = await browser.newPage({ viewport: { width: 720, height: 1280 } });
            await page.setContent(html);
            await page.waitForFunction(
                () => (window as unknown as { __ready?: boolean }).__ready === true,
                null,
                { timeout: 30_000 }
            );
            const found = await page.evaluate(async () => {
                const stage = window as unknown as {
                    __seek(t: number): void;
                    __seekSettled?: () => Promise<void>;
                };
                stage.__seek(1);
                const settled = typeof stage.__seekSettled === 'function';
                await stage.__seekSettled?.();
                const video = document.querySelector('video.clip') as HTMLVideoElement | null;
                return {
                    settled,
                    exists: !!video,
                    muted: video?.muted ?? false,
                    source: video?.getAttribute('src') ?? '',
                    // The photo stays behind the clip: if the clip never loads, the frame is not blank.
                    photoBehind: !!document.querySelector('.bd')?.getAttribute('style')?.includes('background-image'),
                };
            });
            expect(found).toMatchObject({
                settled: true,
                exists: true,
                muted: true,
                source: 'https://res.cloudinary.com/demo/video/upload/stock-1.mp4',
                photoBehind: true,
            });
        } finally {
            await browser.close();
        }
    }, 120_000);
});
