import { describe, expect, it } from 'vitest';

import { alignScriptToTranscript, normalizeWord, wordsMatch } from '../src/modules/audio/script-align';

const heard = (text: string, startSec: number, endSec: number) => ({ text, startSec, endSec });

/**
 * The shape a real Egyptian Arabic transcript has: the words are there, several are misheard, and
 * two are missing entirely. The script is the truth, so the times must come from the audio.
 */
const SCRIPT = ['كان', 'فيه', 'ضو', 'غريب،', 'وإشارات', 'على', 'الشاشات', 'شكلها', 'عادي،', 'وهي', 'في', 'الحقيقة'];
const TRANSCRIPT = [
    heard('كان', 47.2, 47.4),
    heard('فيه', 47.4, 47.66),
    heard('دوغريب', 47.66, 48.6), // two script words heard as one
    heard('وإشارات', 49.12, 49.72),
    heard('على', 49.72, 49.9),
    heard('الشاشة', 49.9, 50.44), // one letter out
    heard('لها', 50.6, 51.06), // شكلها, mangled beyond matching
    heard('عادي', 51.06, 51.76),
    heard('وهي', 51.84, 52.1),
    heard('في', 52.1, 52.28),
    heard('الحقيقة', 52.28, 53.2),
];

describe('script alignment', () => {
    it('normalises the letter forms Arabic writes either way', () => {
        expect(normalizeWord('شكلها،')).toBe('شكلها');
        expect(normalizeWord('إشارات')).toBe(normalizeWord('اشارات'));
        expect(normalizeWord('على')).toBe(normalizeWord('علي'));
    });

    it('accepts one misheard letter and refuses a different word', () => {
        expect(wordsMatch('الشاشات', 'الشاشة')).toBe(true);
        expect(wordsMatch('ضو', 'دو')).toBe(false); // two letters, too short to forgive
        expect(wordsMatch('شكلها', 'لها')).toBe(false);
    });

    it('takes the transcript time for every word it matched', () => {
        const result = alignScriptToTranscript(SCRIPT, TRANSCRIPT, 60);
        expect(result.words[0]).toMatchObject({ text: 'كان', startSec: 47.2, source: 'transcript' });
        expect(result.words[6]).toMatchObject({ text: 'الشاشات', startSec: 49.9, source: 'transcript' });
        expect(result.words[8]).toMatchObject({ text: 'عادي،', startSec: 51.06, source: 'transcript' });
        expect(result.words[11]).toMatchObject({ text: 'الحقيقة', startSec: 52.28, source: 'transcript' });
    });

    it('interpolates only inside a gap and reports it', () => {
        const result = alignScriptToTranscript(SCRIPT, TRANSCRIPT, 60);
        // ضو and غريب were heard as one word, so both fall between فيه and وإشارات.
        expect(result.words[2].source).toBe('interpolated');
        expect(result.words[3].source).toBe('interpolated');
        expect(result.words[2].startSec).toBeCloseTo(47.66, 2);
        expect(result.words[3].endSec).toBeCloseTo(49.12, 2);
        // شكلها was misheard as لها, so it sits between الشاشات and عادي.
        expect(result.words[7].source).toBe('interpolated');
        // One word in the gap, so it takes the whole of it: from the word before to the word after.
        expect(result.words[7].startSec).toBeCloseTo(50.44, 2);
        expect(result.words[7].endSec).toBeCloseTo(51.06, 2);
        expect(result.gaps.map((gap) => gap.fromWord)).toEqual([2, 7]);
    });

    it('reports coverage so a caller can refuse a transcript it cannot trust', () => {
        const result = alignScriptToTranscript(SCRIPT, TRANSCRIPT, 60);
        expect(result.total).toBe(12);
        expect(result.matched).toBe(9);
        expect(result.coverage).toBeCloseTo(9 / 12, 3);
        const poor = alignScriptToTranscript(SCRIPT, [heard('تماما', 1, 2)], 60);
        expect(poor.coverage).toBeLessThan(0.1);
    });

    it('keeps the words in order and every word timed', () => {
        const result = alignScriptToTranscript(SCRIPT, TRANSCRIPT, 60);
        expect(result.words.map((word) => word.text)).toEqual(SCRIPT);
        for (let index = 1; index < result.words.length; index += 1) {
            expect(result.words[index].startSec).toBeGreaterThanOrEqual(result.words[index - 1].startSec);
            expect(result.words[index].endSec).toBeGreaterThanOrEqual(result.words[index].startSec);
        }
    });
});
