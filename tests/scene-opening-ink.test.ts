import { describe, expect, it } from 'vitest';

import {
    MIN_SCENE_OPENING_INK,
    parseFrameInkShare,
    sceneOpeningInk,
} from '../src/modules/advertisements/render-validation';

const metadata = (frames: { t: number; avg: number }[]): string =>
    frames
        .map(
            (frame) =>
                `frame:0    pts:0       pts_time:${frame.t}\n` +
                `lavfi.signalstats.YMIN=0\n` +
                `lavfi.signalstats.YMAX=255\n` +
                `lavfi.signalstats.YAVG=${frame.avg}\n`
        )
        .join('');

describe('the ink a scene opens with', () => {
    it('reads the share drawn out of the thresholded frame', () => {
        const frames = parseFrameInkShare(metadata([{ t: 0, avg: 25.5 }, { t: 0.25, avg: 255 }]));
        expect(frames).toHaveLength(2);
        expect(frames[0].ink).toBeCloseTo(0.1, 3);
        expect(frames[1].ink).toBeCloseTo(1, 3);
    });

    it('picks the frame each scene opens on, not the first frame of the film', () => {
        const frames = parseFrameInkShare(metadata([
            { t: 0, avg: 0 },
            { t: 0.25, avg: 0 },
            { t: 6.5, avg: 0.5 },
            { t: 6.75, avg: 120 },
        ]));
        const openings = sceneOpeningInk(frames, [0, 6.5]);
        expect(openings.map((opening) => opening.timeSec)).toEqual([0, 6.5]);
        expect(openings[1].ink).toBeLessThan(MIN_SCENE_OPENING_INK);
    });

    it('would have refused the blank card and passed the card that draws', () => {
        const frames = parseFrameInkShare(metadata([
            { t: 12.75, avg: 0.7 },
            { t: 13.0, avg: 0.9 },
            { t: 23.75, avg: 30 },
        ]));
        const openings = sceneOpeningInk(frames, [12.75, 23.75]);
        expect(openings[0].ink).toBeLessThan(MIN_SCENE_OPENING_INK);
        expect(openings[1].ink).toBeGreaterThan(MIN_SCENE_OPENING_INK);
    });
});
