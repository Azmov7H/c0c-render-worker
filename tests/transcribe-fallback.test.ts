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
        return words(`heard by ${request.modelId}`);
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
