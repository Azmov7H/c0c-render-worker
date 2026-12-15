import { describe, expect, it } from 'vitest';

import { renderScenesHtml } from '../src/modules/advertisements/scenes-engine';
import { SCENES_SCHEMA_VERSION } from '../src/modules/advertisements/scenes.schema';

/**
 * The channel's mark on a scenes video.
 *
 * The motion engine's mark is pinned in channel-mark.test.ts. This engine draws its own frame, and it
 * draws it differently: the stage is rebuilt on every seek, so a mark placed inside it would be
 * dropped on the next frame. It therefore sits beside the stage as one element that stays on the
 * picture for the whole video, which is what makes it cover every scene rather than only the scene
 * that happened to be on screen when the document was written.
 *
 * No render can prove this today (the month's render pool is spent until 1 January), so the proof is
 * the document: whose text the mark carries, that it exists exactly once, that it is outside the
 * stage, and where it sits on the frame.
 */
const planOf = (sceneCount: number) => ({
    version: SCENES_SCHEMA_VERSION,
    language: 'ar' as const,
    direction: 'rtl' as const,
    topic: 'موضوع',
    theme: {
        name: 'Avyra dark',
        background: '#07090b',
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
    },
    scenes: Array.from({ length: sceneCount }, (_, index) => ({
        id: `s${index + 1}`,
        section: 'القصة',
        start: index * 4,
        end: (index + 1) * 4,
        narration: 'نص',
        words: [['كلمة', 0, 0.4]],
        components: [{ kind: 'kinetic' as const, props: { words: [{ text: 'كلمة', at: 0 }] } }],
        backdrop: { query: 'server room', dim: 0.72 },
    })),
});

const options = { width: 1080, height: 1920, fps: 30 };
const marks = (html: string) => [...html.matchAll(/<div id="channel-mark"[^>]*>([^<]*)<\/div>/g)].map((m) => m[1]);

describe('the channel mark on a scenes video', () => {
    it('carries the channel\'s own text, exactly once, however many scenes there are', () => {
        const one = renderScenesHtml(planOf(1) as never, { ...options, mark: 'أسئلة نص الليل' });
        const three = renderScenesHtml(planOf(3) as never, { ...options, mark: 'أسئلة نص الليل' });

        expect(marks(one)).toEqual(['أسئلة نص الليل']);
        expect(marks(three)).toEqual(['أسئلة نص الليل']);
        // One mark for the whole video is the right shape here, and it is the only place it appears.
        expect(three.split('id="channel-mark"').length - 1).toBe(1);
    });

    it('stands outside the stage, so a seek cannot drop it', () => {
        const html = renderScenesHtml(planOf(3) as never, { ...options, mark: 'أسئلة نص الليل' });

        // Directly after the stage element, not inside it.
        expect(html).toMatch(/<div id="stage"[^>]*><\/div>\s*<div id="channel-mark"/);
        const stage = html.slice(html.indexOf('<div id="stage"'), html.indexOf('<div id="channel-mark"'));
        expect(stage).not.toContain('channel-mark');
    });

    it('sits top right on the picture, above the stage', () => {
        const html = renderScenesHtml(planOf(1) as never, { ...options, mark: 'أسئلة نص الليل' });

        expect(html).toMatch(/#channel-mark\{[^}]*top:2\.6%/);
        expect(html).toMatch(/#channel-mark\{[^}]*right:2\.6%/);
        expect(html).toMatch(/#channel-mark\{[^}]*z-index:900/);
        expect(html).toMatch(/#channel-mark\{[^}]*color:#fff/);
    });

    it('draws no mark at all when the identity has nothing to put in one', () => {
        const html = renderScenesHtml(planOf(2) as never, options);

        expect(html).not.toContain('id="channel-mark"');
        expect(html).not.toContain('#channel-mark{');
    });
});
