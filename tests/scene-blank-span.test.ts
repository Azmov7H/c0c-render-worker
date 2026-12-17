import { describe, expect, it } from 'vitest';

import {
    SCENE_INK_FLOOR,
    bandInkShare,
    blankRunInScene,
} from '../src/modules/advertisements/render-validation';

/**
 * The check that has to catch a scene drawing nothing, measured the way the film that exposed it
 * needed: against the band's own median, across the scene's whole span, and as a run rather than a
 * single frame so a scene arriving is not a scene that is blank.
 */
describe('the share of a band that sits off its own median', () => {
    it('is zero for a gradient that only the absolute threshold could see', () => {
        // The blank band of the film: a dark ground with a slight gradient across it, from 18 to 30.
        // Its median is 24 and nothing is more than 12 off it, so almost none of it reads as drawn -
        // while an absolute "brighter than 60" test or a luma-range test sees a gradient everywhere.
        const width = 192;
        const height = 108;
        const gray = new Uint8Array(width * height);
        for (let y = 0; y < height; y += 1) {
            for (let x = 0; x < width; x += 1) gray[y * width + x] = Math.round(18 + (x / (width - 1)) * 12);
        }
        expect(bandInkShare(gray)).toBeLessThan(SCENE_INK_FLOOR);
    });

    it('is high for a band carrying words', () => {
        const gray = new Uint8Array(192 * 108).fill(20);
        // A block of type: a sixth of the band at full brightness, the rest on the ground.
        for (let y = 40; y < 70; y += 1) for (let x = 40; x < 150; x += 1) gray[y * 192 + x] = 235;
        expect(bandInkShare(gray)).toBeGreaterThan(SCENE_INK_FLOOR * 4);
    });
});

describe('a blank stretch inside a scene', () => {
    const frames = (values: number[]) => values.map((ink, index) => ({ timeSec: index / 2, ink }));

    it('finds a scene that draws and then goes blank for three seconds', () => {
        const run = blankRunInScene(frames([0.02, 0.03, 0.001, 0.001, 0.001, 0.001, 0.001, 0.001, 0.02]), 0, 5);
        expect(run).not.toBeNull();
        expect(run?.seconds).toBeGreaterThanOrEqual(1.5);
    });

    it('does not call a scene arriving a blank scene', () => {
        // Half a second under the floor while the scene fades in, then it draws.
        const run = blankRunInScene(frames([0.0, 0.001, 0.02, 0.03, 0.03]), 0, 3);
        expect(run).toBeNull();
    });
});
