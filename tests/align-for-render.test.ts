import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { alignNarrationForRender, scriptWordsOf } from '../src/modules/audio/align-for-render';

const alignment = (words: { text: string; startSec: number; endSec: number; source: 'transcript' | 'interpolated' }[]) => ({
    alignment: { words, coverage: 1, gaps: [], matched: words.length, total: words.length },
    model: 'small' as const,
    requested: 'medium' as const,
    fallbackReason: 'medium: out of memory',
    cache: 'hit' as const,
    loadMs: 1,
    decodeMs: 2,
    wallMs: 3,
    peakRssMb: 4,
    windows: 1,
    failedWindows: 0,
    attempts: [],
});

const cacheDir = () => mkdtempSync(join(tmpdir(), 'align-render-'));
const options = () => ({
    narrationPath: '/tmp/narration.wav',
    segments: [{ text: 'one two' }, { text: 'three' }],
    cacheDir: cacheDir(),
    budgetMs: 1000,
});

describe('alignment ahead of a render', () => {
    it('reads the script from the analysis text, not from a transcript', () => {
        expect(scriptWordsOf([{ text: 'hello  there' }, { text: 'world' }])).toEqual(['hello', 'there', 'world']);
        expect(scriptWordsOf(undefined)).toEqual([]);
    });

    it('hands back the heard words and the model that heard them', async () => {
        let asked: unknown;
        const got = await alignNarrationForRender(options(), async (request) => {
            asked = request;
            return alignment([
                { text: 'one', startSec: 0, endSec: 1, source: 'transcript' },
                { text: 'two', startSec: 1, endSec: 2, source: 'transcript' },
                { text: 'three', startSec: 2, endSec: 3, source: 'transcript' },
            ]);
        });
        expect((asked as { scriptWords: string[] }).scriptWords).toEqual(['one', 'two', 'three']);
        expect(got?.wordTimings).toHaveLength(3);
        expect(got?.provenance).toEqual({ alignmentModel: 'small', alignmentModelReason: 'medium: out of memory' });
        // The job records this beside the model, so a render whose captions drift can be told from
        // one that aligned cleanly without reading a log.
        expect(got?.coverage).toBe(1);
    });

    it('never hands back an interpolated timeline as if it had been heard', async () => {
        const got = await alignNarrationForRender(options(), async () =>
            alignment([{ text: 'one', startSec: 0, endSec: 1, source: 'interpolated' }])
        );
        expect(got).toBeNull();
    });

    it('does nothing when there is no narration to align', async () => {
        const got = await alignNarrationForRender({ ...options(), narrationPath: null }, async () => {
            throw new Error('should not run');
        });
        expect(got).toBeNull();
    });

    it('does nothing when the script is one word, which would place one caption and invent the rest', async () => {
        const got = await alignNarrationForRender({ ...options(), segments: [{ text: 'hello' }] }, async () => {
            throw new Error('should not run');
        });
        expect(got).toBeNull();
    });
});
