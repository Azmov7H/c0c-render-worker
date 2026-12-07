import { describe, it, expect } from 'vitest';

import { parseSilenceWindows, speechSpans } from '../src/modules/advertisements/narration-spans';

const log = (lines: string[]) => lines.join('\n');

describe('narration speech spans', () => {
    it('reads the windows ffmpeg reports', () => {
        const windows = parseSilenceWindows(
            log([
                '[silencedetect @ 0x1] silence_start: 1.2',
                '[silencedetect @ 0x1] silence_end: 2.5 | silence_duration: 1.3',
                '[silencedetect @ 0x1] silence_start: 4',
                '[silencedetect @ 0x1] silence_end: 4.5 | silence_duration: 0.5',
            ])
        );
        expect(windows).toEqual([
            { start: 1.2, end: 2.5 },
            { start: 4, end: 4.5 },
        ]);
    });

    it('runs an unterminated silence to the end of the file', () => {
        const windows = parseSilenceWindows(log(['silence_start: 5.5']), 9);
        expect(windows).toEqual([{ start: 5.5, end: 9 }]);
    });

    it('inverts silence into the stretches that carry speech', () => {
        const spans = speechSpans(
            log(['silence_start: 1.2', 'silence_end: 2.5 | silence_duration: 1.3', 'silence_start: 4', 'silence_end: 4.5']),
            6
        );
        expect(spans).toEqual([
            { start: 0, end: 1.2 },
            { start: 2.5, end: 4 },
            { start: 4.5, end: 6 },
        ]);
    });

    it('keeps a breath inside one span', () => {
        const spans = speechSpans(
            log(['silence_start: 1', 'silence_end: 1.1', 'silence_start: 1.2', 'silence_end: 1.25']),
            3,
            { minSpeechSec: 0.4, minGapSec: 0.25 }
        );
        expect(spans).toEqual([{ start: 0, end: 3 }]);
    });

    it('splits on a real pause and drops a click too short to be a line', () => {
        const spans = speechSpans(
            log(['silence_start: 1', 'silence_end: 1.35', 'silence_start: 1.5', 'silence_end: 1.8']),
            3,
            { minSpeechSec: 0.4, minGapSec: 0.25 }
        );
        expect(spans).toEqual([
            { start: 0, end: 1 },
            { start: 1.8, end: 3 },
        ]);
    });

    it('returns one span for a file with no silence at all', () => {
        expect(speechSpans('', 12)).toEqual([{ start: 0, end: 12 }]);
    });

    it('returns nothing for a file of unknown length', () => {
        expect(speechSpans('silence_start: 0', 0)).toEqual([]);
    });
});
