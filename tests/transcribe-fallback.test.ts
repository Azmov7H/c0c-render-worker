import { describe, expect, it } from 'vitest';

import {
    ALIGNMENT_MODELS,
    DEFAULT_ALIGNMENT_MODEL,
    TranscriptionUnavailable,
    classifyTranscriptionFailure,
    transcribeForAlignment,
} from '../src/modules/audio/transcribe';

const words = (text: string) => [{ text, startSec: 0, endSec: 1 }];

/** A transcriber that fails for the models it is told to fail, and succeeds for the rest. */
const failing = (fail: Record<string, Error | 'hang'>) => {
    const asked: string[] = [];
    const transcribe = async (request: { modelId: string }) => {
        asked.push(request.modelId);
        const outcome = fail[request.modelId];
        if (outcome === 'hang') return new Promise<never>(() => undefined);
        if (outcome) throw outcome;
        return { words: words(`heard by ${request.modelId}`), counters: { loadMs: 5, decodeMs: 50, windows: 1, failedWindows: 0 } };
    };
    return { transcribe, asked };
};

describe('which model aligns the narration', () => {
    it('defaults to medium, the model the accuracy numbers belong to', () => {
        expect(DEFAULT_ALIGNMENT_MODEL).toBe('medium');
        expect(ALIGNMENT_MODELS.medium).toBe('Xenova/whisper-medium');
        expect(ALIGNMENT_MODELS.small).toBe('Xenova/whisper-small');
    });

    it('uses the requested model when it runs, and records it', async () => {
        const { transcribe, asked } = failing({});
        const result = await transcribeForAlignment({ audioPath: 'a.wav', transcribe, budgetMs: 5_000 });
        expect(asked).toEqual(['medium']);
        expect(result.model).toBe('medium');
        expect(result.requested).toBeUndefined();
        expect(result.fallbackReason).toBeUndefined();
        expect(result.words[0].text).toBe('heard by medium');
    });

    it('falls back to small when medium cannot be loaded, and the words still come back', async () => {
        const { transcribe, asked } = failing({ medium: new Error('Could not locate file: model.onnx') });
        const result = await transcribeForAlignment({ audioPath: 'a.wav', transcribe, budgetMs: 5_000 });
        expect(asked).toEqual(['medium', 'small']);
        // What the advertisement records is the model that actually ran.
        expect(result.model).toBe('small');
        expect(result.requested).toBe('medium');
        expect(result.fallbackReason).toMatch(/medium: the model could not be downloaded or loaded/);
        expect(result.words[0].text).toBe('heard by small');
    });

    it('falls back when medium runs out of memory', async () => {
        const { transcribe } = failing({ medium: new Error('RuntimeError: out of memory') });
        const result = await transcribeForAlignment({ audioPath: 'a.wav', transcribe, budgetMs: 5_000 });
        expect(result.model).toBe('small');
        expect(result.fallbackReason).toMatch(/out of memory/);
    });

    it('falls back when medium runs past its budget', async () => {
        const { transcribe, asked } = failing({ medium: 'hang' });
        const result = await transcribeForAlignment({ audioPath: 'a.wav', transcribe, budgetMs: 30 });
        expect(asked).toEqual(['medium', 'small']);
        expect(result.model).toBe('small');
        expect(result.fallbackReason).toMatch(/longer than its step allows/);
    });

    it('fails by name when the small model cannot run either, rather than returning a guess', async () => {
        const { transcribe } = failing({
            medium: new Error('model.onnx not found'),
            small: new Error('out of memory'),
        });
        await expect(transcribeForAlignment({ audioPath: 'a.wav', transcribe, budgetMs: 5_000 })).rejects.toBeInstanceOf(
            TranscriptionUnavailable
        );
        await expect(transcribeForAlignment({ audioPath: 'a.wav', transcribe, budgetMs: 5_000 })).rejects.toThrow(
            /medium: the model could not be downloaded or loaded; small: the model ran out of memory/
        );
    });

    it('honours an explicit small request without a pointless retry', async () => {
        const { transcribe, asked } = failing({ small: new Error('nope') });
        await expect(
            transcribeForAlignment({ audioPath: 'a.wav', transcribe, model: 'small', budgetMs: 5_000 })
        ).rejects.toBeInstanceOf(TranscriptionUnavailable);
        expect(asked).toEqual(['small']);
    });
});

describe('classifying what went wrong', () => {
    it('reads the failures that actually happen in production', () => {
        expect(classifyTranscriptionFailure(new Error('out of memory'))).toBe('memory');
        expect(classifyTranscriptionFailure(new Error('FATAL ERROR: Reached heap limit'))).toBe('memory');
        expect(classifyTranscriptionFailure(new Error('took longer than its budget'))).toBe('budget');
        expect(classifyTranscriptionFailure(new Error('Could not locate file'))).toBe('load');
        expect(classifyTranscriptionFailure('fetch failed')).toBe('load');
    });
});

describe('what a run records about its own attempts', () => {
    it('reports each attempt separately, so a fallback is two rows and not one sum', async () => {
        const { transcribe } = failing({ medium: new Error('out of memory') });
        const result = await transcribeForAlignment({ audioPath: 'a.wav', transcribe, budgetMs: 1000 });
        expect(result.model).toBe('small');
        expect(result.attempts).toEqual([
            { model: 'medium', loadMs: 0, decodeMs: 0, windows: 0, failedWindows: 0, failure: 'memory' },
            { model: 'small', loadMs: 5, decodeMs: 50, windows: 1, failedWindows: 0 },
        ]);
    });

    it('treats a decode that heard nothing as a failure that falls back, not as success with a zero', async () => {
        const asked: string[] = [];
        const transcribe = async (request: { modelId: string }) => {
            asked.push(request.modelId);
            return {
                words: request.modelId === 'medium' ? [] : words('heard by small'),
                counters: { loadMs: 1, decodeMs: 2, windows: 3, failedWindows: 3 },
            };
        };
        const result = await transcribeForAlignment({ audioPath: 'a.wav', transcribe, budgetMs: 1000 });
        expect(asked).toEqual(['medium', 'small']);
        expect(result.model).toBe('small');
        expect(result.fallbackReason).toContain('no words');
        expect(result.attempts[0]).toMatchObject({ model: 'medium', failure: 'silent' });
    });

    it('fails by name when both models hear nothing', async () => {
        const transcribe = async () => ({ words: [], counters: { loadMs: 0, decodeMs: 0, windows: 2, failedWindows: 2 } });
        await expect(transcribeForAlignment({ audioPath: 'a.wav', transcribe, budgetMs: 1000 })).rejects.toThrow(/no words/);
    });

    it('tells the decode when its budget runs out, so it can stop between windows', async () => {
        let seen: number | undefined;
        const transcribe = async (request: { deadlineAt: number }) => {
            seen = request.deadlineAt;
            return { words: words('heard') };
        };
        const before = Date.now();
        await transcribeForAlignment({ audioPath: 'a.wav', transcribe, budgetMs: 5000 });
        expect(seen).toBeGreaterThanOrEqual(before + 4990);
        expect(seen).toBeLessThanOrEqual(Date.now() + 5000);
    });
});

describe('an attempt that lost its budget', () => {
    it('records the windows and milliseconds it actually spent', async () => {
        const transcribe = async (request: { modelId: string }) => {
            if (request.modelId === 'medium') {
                const error = new TranscriptionUnavailable('budget', 'medium stopped at its budget');
                (error as TranscriptionUnavailable & { counters?: unknown }).counters = {
                    loadMs: 7,
                    decodeMs: 1234,
                    windows: 5,
                    failedWindows: 0,
                };
                throw error;
            }
            return { words: words('heard by small'), counters: { loadMs: 1, decodeMs: 2, windows: 1, failedWindows: 0 } };
        };
        const result = await transcribeForAlignment({ audioPath: 'a.wav', transcribe, budgetMs: 1000 });
        expect(result.attempts[0]).toEqual({
            model: 'medium',
            loadMs: 7,
            decodeMs: 1234,
            windows: 5,
            failedWindows: 0,
            failure: 'budget',
        });
    });
});
