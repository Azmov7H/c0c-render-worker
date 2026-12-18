import { describe, expect, it } from 'vitest';

import {
    captionFontSize,
    captionFontStep,
    captionMergedLineFits,
    captionMinFontSize,
} from '../../src/modules/advertisements/caption-fit';

/**
 * The caption band is laid out in the frame's own pixels, so every number in it has to scale with the
 * frame. They were whole pixels once - 45 at 720 and 68 at 1080, where exact scaling is 67.5 - and
 * the band's type was 0.7 percent larger relative to the frame at 1080. A line that needed one step
 * below the caption's size merged into the line before it at 720 and fell back to a line of its own
 * at 1080: the same clause, two layouts, depending on the export size.
 */
const FRAMES = [
    { w: 1280, h: 720 },
    { w: 1920, h: 1080 },
];
const scale = (f: { w: number; h: number }) => Math.sqrt((f.w / 576) * (f.h / 1024));
const avail = (f: { w: number; h: number }) => f.w - 2 * 40 * scale(f) - 2 * 30 * scale(f);
// The same face at twice the size draws a line twice as wide; nothing else about the width matters here.
const widthAt = (chars: number, fs: number) => chars * fs * 0.5;

const decision = (f: { w: number; h: number }, chars: number) => {
    const capFs = captionFontSize(f.h);
    const min = captionMinFontSize(f.h);
    const step = captionFontStep(f.h);
    let fs = capFs;
    let guard = 0;
    while (widthAt(chars, fs) > avail(f) && fs > min && guard++ < 30) fs -= step;
    const wrapped = widthAt(chars, fs) > avail(f);
    return { wrapped, fs, merged: captionMergedLineFits({ wrapped, fs }, capFs) };
};

describe('the caption band at different frame sizes', () => {
    it('scales the type with the frame, fractionally', () => {
        expect(captionFontSize(720)).toBeCloseTo(45, 6);
        expect(captionFontSize(1080)).toBeCloseTo(67.5, 6);
        expect(captionFontSize(1080) / 1080).toBeCloseTo(captionFontSize(720) / 720, 9);
    });

    it('steps the type down in proportion to the frame', () => {
        expect(captionFontStep(1080) / captionFontStep(720)).toBeCloseTo(1.5, 9);
    });

    it('merges a joined line the same way at 720 and at 1080, over widths spanning the boundary', () => {
        const [a, b] = FRAMES;
        const boundary = avail(a) / (captionFontSize(a.h) * 0.5);
        const seen = new Set<boolean>();
        for (let chars = boundary * 0.85; chars <= boundary * 1.15; chars += boundary * 0.005) {
            const at720 = decision(a, chars).merged;
            const at1080 = decision(b, chars).merged;
            expect(at1080, `chars=${chars.toFixed(1)}`).toBe(at720);
            seen.add(at720);
        }
        // The sweep has to cross the decision, or it proves nothing.
        expect(seen.size).toBe(2);
    });
});
