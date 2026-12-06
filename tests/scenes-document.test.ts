import { describe, expect, it } from 'vitest';

import { renderScenesHtml } from '../src/modules/advertisements/scenes-engine';
import { SCENES_SCHEMA_VERSION } from '../src/modules/advertisements/scenes.schema';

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

describe('the scenes document a render screenshots', () => {
    it('carries the photographs the job was queued with', () => {
        const html = renderScenesHtml(plan as never, {
            ...options,
            images: { 'server room': 'https://images.unsplash.com/photo-1' },
        });
        expect(html).toContain('"server room":"https://images.unsplash.com/photo-1"');
    });

    it('drops an image that is not an allowlisted asset', () => {
        const html = renderScenesHtml(plan as never, { ...options, images: { 'server room': 'https://evil.example/x.jpg' } });
        expect(html).toContain('window.__IMAGES__={}');
    });

    it('paints the theme ground on the page, so a missing backdrop cannot read as black', () => {
        const html = renderScenesHtml(plan as never, options);
        expect(html).toContain('background:var(--bg)');
        expect(html).not.toContain('background:transparent');
    });
});

describe('the scene engine\'s clock', () => {
    it('measures word times from the scene start, not from the start of the video', () => {
        const html = renderScenesHtml(plan as never, options);
        // A scene at 13.5s once compared its absolute word times with its own relative clock and
        // drew nothing at all. The subtraction is what keeps later scenes alive.
        expect(html).toContain('[1] - sc.start');
    });

    it('records a component kind it cannot draw instead of dropping it silently', () => {
        const html = renderScenesHtml(plan as never, options);
        expect(html).toContain('__SCENES_SKIPPED__');
    });
});
