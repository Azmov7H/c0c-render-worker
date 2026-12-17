import { describe, expect, it } from 'vitest';

import {
    MIN_SCENE_OPENING_INK,
    SCENE_SETTLE_SEC,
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

describe('the ink a scene settles with', () => {
    it('reads the share drawn out of the thresholded frame', () => {
        const frames = parseFrameInkShare(metadata([{ t: 0, avg: 25.5 }, { t: 0.25, avg: 255 }]));
        expect(frames).toHaveLength(2);
        expect(frames[0].ink).toBeCloseTo(0.1, 3);
        expect(frames[1].ink).toBeCloseTo(1, 3);
    });

    it('measures each scene after its entrance, not on the frame it starts', () => {
        const frames = parseFrameInkShare(metadata([
            { t: 6.5, avg: 0.5 },
            { t: 6.75, avg: 0.6 },
            { t: 6.5 + SCENE_SETTLE_SEC, avg: 200 },
        ]));
        const openings = sceneOpeningInk(frames, [6.5]);
        expect(openings[0].timeSec).toBeCloseTo(6.5 + SCENE_SETTLE_SEC, 3);
        expect(openings[0].ink).toBeGreaterThan(MIN_SCENE_OPENING_INK);
    });

    it('does not refuse a film for its own fade in', () => {
        // The cross-review's numbers on the shipped film: 0.27% at 0s, 1.25% at 0.5s, 2.72% at 2s.
        const frames = parseFrameInkShare(metadata([
            { t: 0, avg: 0.7 },
            { t: 0.5, avg: 3.2 },
            { t: 1.0, avg: 5.0 },
            { t: 2.0, avg: 6.9 },
        ]));
        const openings = sceneOpeningInk(frames, [0]);
        expect(openings[0].ink).toBeGreaterThan(MIN_SCENE_OPENING_INK);
    });

    it('still refuses a scene that is empty once it has arrived', () => {
        // The 13.2s scene from pyramids-v6: 0.27% at its start, and nothing drawn until a cue at 17s.
        const frames = parseFrameInkShare(metadata([
            { t: 13.2, avg: 0.7 },
            { t: 13.65, avg: 0.7 },
            { t: 14.0, avg: 0.8 },
            { t: 14.4, avg: 0.8 },
            { t: 17.0, avg: 6.0 },
        ]));
        const openings = sceneOpeningInk(frames, [13.2]);
        expect(openings[0].ink).toBeLessThan(MIN_SCENE_OPENING_INK);
    });
});
