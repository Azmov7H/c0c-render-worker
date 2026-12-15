import { describe, expect, it } from 'vitest';

import { renderMotionHtml, type CaptionChunk } from '../src/modules/advertisements/motion-engine';
import type { MotionProject } from '../src/modules/advertisements/motion.schema';

/**
 * Where the caption is drawn.
 *
 * Ali asked for the narration under the picture rather than laid over it: the frame keeps its size,
 * the picture gives up a strip at the bottom, and the caption sits in that strip on the theme's
 * ground. Two rules decide the shape and both are pinned here, because both are the kind of thing
 * that looks fine in code and wrong on a phone:
 *
 *   1. A band is drawn only when a caption is drawn. With captions off the picture takes the whole
 *      frame back, rather than leaving an empty letterbox where the words used to be.
 *   2. The band comes out of the picture's height. The stage must be shorter by exactly the band,
 *      or the caption would sit on top of the bottom of the image instead of below it.
 */
const motion = {
    schemaVersion: 'motion.v1',
    contentLanguage: 'ar',
    scenes: [{ id: 'scene-1', durationSec: 4, layers: [] }],
} as unknown as MotionProject;

const captions: CaptionChunk[] = [{ startSec: 0, endSec: 4, text: 'التعليق تحت الصورة' }];

const render = (options: Record<string, unknown>) =>
    renderMotionHtml(motion, {
        width: 1280,
        height: 720,
        fps: 30,
        autoplay: false,
        watermark: false,
        captions,
        ...options,
    } as Parameters<typeof renderMotionHtml>[1]);

describe('the caption band', () => {
    it('puts the caption in a band under the picture and shortens the stage by exactly that band', () => {
        const html = render({ captionBandPx: 140 });

        expect(html).toContain('id="ad-caption-band"');
        expect(html).toContain('--stage-h: 580px');
        // The caption is in the band, not inside the stage.
        const stage = html.slice(html.indexOf('id="ad-stage"'), html.indexOf('id="ad-caption-band"'));
        expect(stage).not.toContain('id="ad-captions"');
    });

    it('draws no band at all when the ad asked for no captions', () => {
        const html = render({ captionBandPx: 140, captions: false });

        expect(html).not.toContain('id="ad-caption-band"');
        expect(html).not.toContain('id="ad-frame"');
        // The picture gets the whole frame back.
        expect(html).toContain('--stage-h: 720px');
    });

    it('keeps the caption over the picture when no band was asked for', () => {
        const html = render({});

        expect(html).not.toContain('id="ad-caption-band"');
        expect(html).toContain('--stage-h: 720px');
        expect(html).toContain('id="ad-captions"');
    });

    it('never takes more than half the frame, whatever it is handed', () => {
        const html = render({ captionBandPx: 5_000 });

        expect(html).toContain('--stage-h: 360px');
    });
});
