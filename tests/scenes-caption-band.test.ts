import { describe, expect, it } from 'vitest';

import { renderScenesHtml } from '../src/modules/advertisements/scenes-engine';
import { SCENES_SCHEMA_VERSION } from '../src/modules/advertisements/scenes.schema';

/**
 * Where the caption is drawn in a scenes video.
 *
 * The motion engine's band is pinned in caption-band.test.ts. The scenes engine draws its own frame,
 * so it needs the same two rules, and they are the kind that look right in code and wrong on a phone:
 *
 *   1. The band exists only when a caption is drawn. With captions off the picture takes the strip
 *      back - no empty letterbox left behind, and no scene column stopping short of it.
 *   2. The band comes out of the picture's height. The scene column ends where the band starts, or
 *      the caption would sit on top of the bottom of the picture instead of under it.
 */
const plan = {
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
    scenes: [
        {
            id: 's1',
            section: 'القصة',
            start: 0,
            end: 4,
            narration: 'نص',
            words: [['كلمة', 0, 0.4]],
            components: [{ kind: 'kinetic' as const, props: { words: [{ text: 'كلمة', at: 0 }] } }],
            backdrop: { query: 'server room', dim: 0.72 },
        },
    ],
};

const options = { width: 1280, height: 720, fps: 30 };

describe('the scenes caption band', () => {
    it('reserves the strip, ends the scene column at it, and marks the stage banded', () => {
        const html = renderScenesHtml(plan as never, { ...options, captionBandPx: 140 });

        expect(html).toContain('window.__CAP_BAND__=140');
        expect(html).toContain('<div id="stage" class="banded">');
        // The picture stops exactly where the band starts.
        expect(html).toContain('window.__SCENE_BOTTOM__=140');
        // The caption is no longer a floating pill: the band is the theme's own ground.
        expect(html).toContain('#stage.banded .caps .pill{background:none');
    });

    it('draws no band and gives the strip back to the picture when captions are off', () => {
        const html = renderScenesHtml(plan as never, { ...options, captionBandPx: 140, captions: false });

        expect(html).toContain('window.__CAP_BAND__=0');
        expect(html).toContain('window.__CAPTIONS__=false');
        expect(html).not.toContain('class="banded"');
        // Only the frame's own margin is left, not the inset the caption band used to reserve.
        expect(html).toContain('window.__SCENE_BOTTOM__=34');
        expect(html).not.toContain('window.__SCENE_BOTTOM__=140');
    });

    it('leaves the caption over the picture when no band was asked for', () => {
        const html = renderScenesHtml(plan as never, options);

        expect(html).toContain('window.__CAP_BAND__=0');
        expect(html).not.toContain('banded');
        expect(html).toContain('window.__SCENE_BOTTOM__=0');
    });

    it('never takes more than half the frame, whatever it is handed', () => {
        const html = renderScenesHtml(plan as never, { ...options, captionBandPx: 5_000 });

        expect(html).toContain('window.__CAP_BAND__=360');
    });
});
