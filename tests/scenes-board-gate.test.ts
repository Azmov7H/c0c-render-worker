import { describe, expect, it } from 'vitest';

import {
    boardGateTargets,
    checkBoardFrame,
    clipToFrame,
    frameFor,
    inkColumns,
    pngSize,
} from '../src/modules/advertisements/scenes-board-gate';

const project = (relation: string, at: number) =>
    ({
        version: 1,
        language: 'ar',
        direction: 'rtl',
        topic: 'sky',
        theme: {},
        scenes: [
            {
                id: 's1',
                section: 'hook',
                start: 10,
                end: 16,
                narration: 'x',
                words: [
                    ['a', 10, 10.4],
                    ['b', 10.4, 11],
                    ['c', 11, 11.5],
                    ['d', 11.5, 12],
                    ['e', 12, 12.6],
                ],
                components: [{ kind: 'board', props: { relation, at, value: 700, unit: 'كيلومتر', noun: 'ارتفاع' } }],
            },
        ],
    }) as never;

describe('the frames a board has to answer for', () => {
    it('measures a quantity board at its cue plus its entrance', () => {
        const targets = boardGateTargets(project('quantity', 2));
        expect(targets).toHaveLength(1);
        expect(targets[0].sceneId).toBe('s1');
        // Word 2 of the scene starts at 11, so the board is due at 11 + the 0.5s entrance.
        expect(targets[0].atSec).toBeCloseTo(11.5, 5);
        // And it must still be absent 0.35s before the word that states it.
        expect(targets[0].beforeSec).toBeCloseTo(10.65, 5);
    });

    it('has no clear frame when the number is spoken on the scene\'s first word', () => {
        const targets = boardGateTargets(project('quantity', 0));
        expect(targets[0].beforeSec).toBeNull();
    });

    it('names the board by its own address, so the gate measures that board and no other', () => {
        const targets = boardGateTargets(project('quantity', 2));
        expect(targets[0].componentIndex).toBe(0);
    });

    it('leaves a change board alone: it carries words, not a value that can fail to draw', () => {
        expect(boardGateTargets(project('change', 2))).toHaveLength(0);
    });

    it('takes the first frame at or after the moment', () => {
        expect(frameFor(1.5, 30)).toBe(45);
        expect(frameFor(1.5001, 30)).toBe(46);
        expect(frameFor(0, 30)).toBe(0);
    });
});

describe('ink in a cropped frame', () => {
    const gray = (width: number, height: number, inked: (x: number, y: number) => boolean, ground = 20, ink = 230) => {
        const buffer = Buffer.alloc(width * height, ground);
        for (let y = 0; y < height; y += 1) {
            for (let x = 0; x < width; x += 1) {
                if (inked(x, y)) buffer[y * width + x] = ink;
            }
        }
        return buffer;
    };

    it('counts the columns a glyph occupies', () => {
        const span = inkColumns(gray(40, 20, (x) => x >= 8 && x < 20), 40, 20);
        expect(span).toEqual({ columns: 12, first: 8, last: 19, width: 40, largestGap: 0, runs: 1 });
    });

    it('finds nothing on flat ground, however bright it is', () => {
        const flat = Buffer.alloc(40 * 20, 200);
        expect(inkColumns(flat, 40, 20).columns).toBe(0);
    });

    it('does not count a single antialiased edge as a drawn glyph', () => {
        const span = inkColumns(gray(40, 20, (x) => x === 12), 40, 20);
        expect(span.columns).toBe(1);
    });

    it('refuses a buffer that does not match its size', () => {
        expect(() => inkColumns(Buffer.alloc(10), 40, 20)).toThrow();
    });
});

describe('the frame a board is measured on', () => {
    it('reports a box inside the frame as inside, and clips a box that runs off it', () => {
        const inside = clipToFrame({ x: 100, y: 50, width: 200, height: 40 }, { width: 1280, height: 720 });
        expect(inside).not.toBeNull();
        expect(inside?.inside).toBe(true);
        const over = clipToFrame({ x: 1200, y: 50, width: 200, height: 40 }, { width: 1280, height: 720 });
        expect(over?.clip.width).toBe(80);
        expect(over?.inside).toBe(false);
        expect(clipToFrame({ x: 1400, y: 50, width: 200, height: 40 }, { width: 1280, height: 720 })).toBeNull();
    });
});

describe('a board that has to prove it drew its number', () => {
    const target = { sceneId: 's1', sceneNumber: 1, atSec: 11.5, beforeSec: 10.65 };
    const span = (columns: number, largestGap = 0, runs = 1) => ({ columns, first: 4, last: 4 + columns, width: 200, largestGap, runs });
    const measurement = (root: number, value: number, unit: number) => ({
        target,
        root: span(root),
        value: span(value),
        unit: span(unit),
        valueInside: true,
        unitInside: true,
        expectAbsent: false,
    });

    it('passes when the number and the unit both have ink', () => {
        expect(() => checkBoardFrame(measurement(60, 40, 20))).not.toThrow();
    });

    it('refuses a card with a unit and no value, and names the scene', () => {
        expect(() => checkBoardFrame(measurement(60, 0, 20))).toThrow(/Scene 1 \(s1\).*no ink where its number goes/);
    });

    it('refuses a number with no unit', () => {
        expect(() => checkBoardFrame(measurement(60, 40, 0))).toThrow(/no ink where its unit goes/);
    });

    it('refuses a unit broken in two on the frame', () => {
        expect(() =>
            checkBoardFrame({ ...measurement(60, 40, 40), unit: span(40, 30, 2) })
        ).toThrow(/broken into 2 fragments/);
    });

    it('catches the sky film\'s break: a 25% hole, under the old ratio', () => {
        expect(() =>
            checkBoardFrame({ ...measurement(60, 40, 40), unit: span(40, 10, 2) })
        ).toThrow(/fragments/);
    });

    it('refuses when the board it names never drew at all', () => {
        expect(() =>
            checkBoardFrame({
                target,
                root: null,
                value: null,
                unit: null,
                valueInside: true,
                unitInside: true,
                expectAbsent: false,
            })
        ).toThrow(/not on the frame at its cue/);
    });

    it('refuses a board on the frame with no ink at all', () => {
        expect(() => checkBoardFrame(measurement(0, 0, 0))).toThrow(/no ink at all/);
    });

    it('refuses a number whose box leaves the frame', () => {
        expect(() =>
            checkBoardFrame({ ...measurement(60, 40, 20), valueInside: false })
        ).toThrow(/outside the frame/);
    });

    it('refuses a board that shows before its number is spoken', () => {
        expect(() =>
            checkBoardFrame({ ...measurement(60, 40, 20), expectAbsent: true })
        ).toThrow(/before its number is spoken/);
    });

    it('passes the frame before the cue when nothing of the board has drawn yet', () => {
        expect(() =>
            checkBoardFrame({ ...measurement(0, 0, 0), expectAbsent: true })
        ).not.toThrow();
    });
});

describe('the crop it decodes', () => {
    it('reads the size a PNG declares', () => {
        const png = Buffer.concat([
            Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
            Buffer.from([0, 0, 0, 13]),
            Buffer.from('IHDR'),
            (() => {
                const size = Buffer.alloc(8);
                size.writeUInt32BE(200, 0);
                size.writeUInt32BE(48, 4);
                return size;
            })(),
        ]);
        expect(pngSize(png)).toEqual({ width: 200, height: 48 });
    });

    it('refuses something that is not a PNG', () => {
        expect(() => pngSize(Buffer.from('not a png at all, really'))).toThrow(/not a PNG/);
    });
});

const crop = (width: number, height: number, bars: { from: number; to: number; top: number; bottom: number }[]) => {
    const gray = Buffer.alloc(width * height, 40);
    for (const bar of bars) {
        for (let x = bar.from; x <= bar.to; x += 1) {
            for (let y = bar.top; y <= bar.bottom; y += 1) gray[y * width + x] = 220;
        }
    }
    return gray;
};

describe('one word against a word broken in two', () => {
    it('keeps a gap on one baseline as one word - the Arabic alef does not join the letter after it', () => {
        const gray = crop(100, 50, [
            { from: 10, to: 19, top: 10, bottom: 40 },
            { from: 30, to: 39, top: 10, bottom: 40 },
        ]);
        const span = inkColumns(gray, 100, 50);
        expect(span.largestGap).toBeGreaterThanOrEqual(8);
        expect(span.runs).toBe(1);
    });

    it('still calls a unit broken when its second fragment sits on a second line', () => {
        const gray = crop(100, 50, [
            { from: 10, to: 19, top: 8, bottom: 22 },
            { from: 30, to: 39, top: 30, bottom: 44 },
        ]);
        const span = inkColumns(gray, 100, 50);
        expect(span.runs).toBe(2);
    });
});
