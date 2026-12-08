import { describe, expect, it } from 'vitest';

import { findEmptyFrameRun, parseFrameInk } from '../src/modules/advertisements/render-validation';

const frame = (timeSec: number, min: number, max: number): string =>
    `frame:0    pts:${Math.round(timeSec * 1000)}    pts_time:${timeSec}\nlavfi.signalstats.YMIN=${min}\nlavfi.signalstats.YMAX=${max}\n`;

describe('empty frame detection', () => {
    it('reads the luma spread of every frame', () => {
        const ink = parseFrameInk(frame(0, 16, 20) + frame(0.5, 16, 190));
        expect(ink).toEqual([
            { timeSec: 0, range: 4 },
            { timeSec: 0.5, range: 174 },
        ]);
    });

    it('catches a scene that draws nothing for a second or more', () => {
        const text = frame(0, 16, 190) + frame(0.5, 16, 22) + frame(1, 16, 21) + frame(1.5, 16, 21);
        expect(findEmptyFrameRun(parseFrameInk(text))).toEqual({ startSec: 0.5, seconds: 1 });
    });

    it('does not fail a frame that carries content', () => {
        const text = frame(0, 16, 20) + frame(0.5, 16, 180) + frame(1, 16, 190) + frame(1.5, 16, 200);
        expect(findEmptyFrameRun(parseFrameInk(text))).toBeNull();
    });

    it('does not fail a video that is flat before it has drawn anything', () => {
        const text = frame(0, 16, 20) + frame(0.5, 16, 20) + frame(1, 16, 20) + frame(1.5, 16, 20);
        expect(findEmptyFrameRun(parseFrameInk(text))).toBeNull();
    });

    it('does not fail a fade that passes through one flat frame', () => {
        const text = frame(0, 16, 180) + frame(0.5, 16, 20) + frame(1, 16, 150);
        expect(findEmptyFrameRun(parseFrameInk(text))).toBeNull();
    });
});
