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
        // شكلها was misheard as لها, and that is one word inside a one-word gap, so the transcriber's
        // time is adopted rather than guessed across the span (see the gap adoption tests below).
        expect(result.words[7].source).toBe('transcript');
        expect(result.words[7].startSec).toBeCloseTo(50.6, 2);
        expect(result.words[7].endSec).toBeCloseTo(51.06, 2);
        expect(result.gaps.map((gap) => gap.fromWord)).toEqual([2]);
    });

    it('reports coverage so a caller can refuse a transcript it cannot trust', () => {
        const result = alignScriptToTranscript(SCRIPT, TRANSCRIPT, 60);
        expect(result.total).toBe(12);
        // Nine matched outright, plus the one word adopted from inside a gap: a measured time either
        // way, which is what coverage is meant to count.
        expect(result.matched).toBe(10);
        expect(result.coverage).toBeCloseTo(10 / 12, 3);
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

describe('gap adoption', () => {
    // Two placed words with a gap between them, and whatever the transcript put inside it. The words
    // inside are deliberately not mishearings of the script words, so the only reason they are in the
    // gap is that the text did not match.
    const script = ['واحد', 'اتنين', 'تلاتة', 'اربعة', 'خمسة'];
    const placed = (middle: Array<{ text: string; startSec: number; endSec: number }>) => [
        heard('واحد', 0, 1),
        heard('اتنين', 1, 2),
        ...middle,
        heard('خمسة', 6, 7),
    ];

    it('takes the measured time of the words inside a gap when the count matches exactly', () => {
        const result = alignScriptToTranscript(script, placed([heard('كتاب', 2.2, 3), heard('قلم', 3, 4.2)]), 7);
        expect(result.words[2]).toMatchObject({ text: 'تلاتة', startSec: 2.2, endSec: 3, source: 'transcript' });
        expect(result.words[3]).toMatchObject({ text: 'اربعة', startSec: 3, endSec: 4.2, source: 'transcript' });
        expect(result.gaps).toEqual([]);
    });

    it('leaves the gap interpolated when the transcript heard fewer words than the gap holds', () => {
        const result = alignScriptToTranscript(script, placed([heard('كتاب', 3, 4.2)]), 7);
        expect(result.words[2].source).toBe('interpolated');
        expect(result.words[3].source).toBe('interpolated');
        expect(result.gaps.map((gap) => [gap.fromWord, gap.words])).toEqual([[2, 2]]);
    });

    it('leaves the gap interpolated when the transcript heard more words than the gap holds', () => {
        const result = alignScriptToTranscript(
            script,
            placed([heard('كتاب', 2, 2.8), heard('قلم', 3, 3.8), heard('ورق', 4, 4.4)]),
            7
        );
        expect(result.words[2].source).toBe('interpolated');
        expect(result.words[3].source).toBe('interpolated');
        expect(result.gaps.map((gap) => [gap.fromWord, gap.words])).toEqual([[2, 2]]);
    });

    it('never adopts a word that starts before the span, so adjacency is what decides', () => {
        // 'كتاب' starts at 1.8, before the word on the left ends at 2, so it is not inside the gap.
        const result = alignScriptToTranscript(
            ['واحد', 'اتنين', 'تلاتة', 'خمسة'],
            [heard('واحد', 0, 1), heard('اتنين', 1, 2), heard('كتاب', 1.8, 2.6), heard('خمسة', 6, 7)],
            7
        );
        expect(result.words[2].source).toBe('interpolated');
        expect(result.gaps.map((gap) => [gap.fromWord, gap.words])).toEqual([[2, 1]]);
    });

    it('leaves a span wider than three words alone, where a coincidence would cost the most', () => {
        const long = ['واحد', 'a1', 'a2', 'a3', 'a4', 'خمسة'];
        const middle = [heard('كتاب', 1.2, 1.6), heard('قلم', 1.8, 2.2), heard('ورق', 2.4, 2.8), heard('بابا', 3, 3.4)];
        const result = alignScriptToTranscript(long, [heard('واحد', 0, 1), ...middle, heard('خمسة', 6, 7)], 7);
        expect(result.words.slice(1, 5).every((word) => word.source === 'interpolated')).toBe(true);
    });
});
