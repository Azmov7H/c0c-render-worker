import { describe, expect, it } from 'vitest';

import { renderMotionHtml, type CaptionChunk } from '../src/modules/advertisements/motion-engine';
import type { MotionProject } from '../src/modules/advertisements/motion.schema';

/**
 * The term chip on the motion path - the photograph with the slow drift, which is the frame the
 * reference describes.
 *
 * No render can show it today (the month's render pool is spent until 1 January), so the proof is the
 * frame document: whether the element exists, whose word it carries, where it sits, and that it is
 * shown and hidden with its own scene. The rule itself is pinned once in term-chip.test.ts; this file
 * is about the motion document honouring it.
 */
const scene = (id: string, term?: string) => ({
    sceneId: id,
    id,
    intent: 'a beat of the narration',
    durationSec: 4,
    language: 'ar',
    direction: 'rtl',
    ...(term ? { term } : {}),
    transitionIn: { type: 'fade', durationSec: 0.3 },
    transitionOut: { type: 'fade', durationSec: 0.3 },
    layers: [],
});

const motionOf = (scenes: unknown[]) =>
    ({ schemaVersion: 'motion.v1', contentLanguage: 'ar', scenes }) as unknown as MotionProject;

const caption = (text: string, startSec = 0, endSec = 4): CaptionChunk => ({ startSec, endSec, text });

const render = (scenes: unknown[], options: Record<string, unknown> = {}) =>
    renderMotionHtml(motionOf(scenes), {
        width: 1080,
        height: 1920,
        fps: 30,
        autoplay: false,
        watermark: false,
        identity: undefined,
        captions: false,
        ...options,
    } as unknown as Parameters<typeof renderMotionHtml>[1]);

const chipsOf = (html: string) =>
    [...html.matchAll(/<div class="ad-termchip" data-chip="([^"]+)"[^>]*>([^<]*)<\/div>/g)].map((m) => ({ scene: m[1], text: m[2] }));

describe('the term chip on a motion frame', () => {
    it('is drawn on the picture with the captions off, one per scene that names something', () => {
        const html = render([scene('scene-1', 'المريخ'), scene('scene-2')]);

        expect(chipsOf(html)).toEqual([{ scene: 'scene-1', text: 'المريخ' }]);
        // A scene with no term draws nothing at all, not an empty pill.
        expect(html.split('data-chip="scene-2"').length - 1).toBe(0);
    });

    it('is refused when the caption on the picture already says the word', () => {
        const said = render([scene('scene-1', 'المريخ')], { captions: [caption('كان في حياة على المريخ')] });
        const unsaid = render([scene('scene-1', 'المريخ')], { captions: [caption('كان في حياة على الكوكب')] });

        expect(chipsOf(said)).toEqual([]);
        expect(chipsOf(unsaid)).toEqual([{ scene: 'scene-1', text: 'المريخ' }]);
    });

    it('sits bottom centre as a dark pill in white bold, lifted clear of a caption drawn over the picture', () => {
        const banded = render([scene('scene-1', 'المريخ')], { captions: [caption('كلام آخر')], captionBandPx: 140 });
        const overPicture = render([scene('scene-1', 'المريخ')], { captions: [caption('كلام آخر')] });

        expect(banded).toMatch(/\.ad-termchip \{[^}]*left: 50%/);
        expect(banded).toMatch(/\.ad-termchip \{[^}]*translateX\(-50%\)/);
        expect(banded).toMatch(/\.ad-termchip \{[^}]*background: rgba\(8,10,14,0\.82\)/);
        expect(banded).toMatch(/\.ad-termchip \{[^}]*color: #ffffff/);
        expect(banded).toMatch(/\.ad-termchip \{[^}]*font: 700/);
        expect(banded).toMatch(/\.ad-termchip \{[^}]*border-radius: 999px/);
        // In a strip the picture owns its whole height, so the chip sits at its foot.
        expect(banded).toContain('data-chip="scene-1" aria-hidden="true" style="bottom:3.2%"');
        // Over the picture the caption is at the foot, so the chip is lifted out of its line.
        expect(overPicture).toContain('data-chip="scene-1" aria-hidden="true" style="bottom:22%"');
    });

    it('is shown and hidden with its own scene', () => {
        const html = render([scene('scene-1', 'المريخ')]);

        expect(html).toContain("var chip = document.querySelector('[data-chip=\"' + scene.id + '\"]');");
        expect(html).toContain("if (chip) chip.style.display = 'block';");
        expect(html).toContain("if (chip) chip.style.display = 'none';");
        expect(html).toMatch(/\.ad-termchip \{[^}]*display: none;/);
    });
});
