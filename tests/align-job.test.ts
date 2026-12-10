import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { OVERLAP_SEC, WINDOW_SEC, modelIsCached, readWavSamples } from '../src/modules/audio/align-job';
import { ALIGNMENT_MODELS } from '../src/modules/audio/transcribe';

describe('the alignment job', () => {
    it('decodes on the window and overlap the accuracy numbers were measured on', () => {
        expect(WINDOW_SEC).toBe(30);
        expect(OVERLAP_SEC).toBe(2);
    });

    it('reads a 16 kHz mono wav into samples whisper can take', () => {
        const samples = readWavSamples('fixtures/asr/narration16k.wav');
        // The fixture is 345.99s at 16 kHz.
        expect(samples.length).toBeGreaterThan(345 * 16000);
        expect(samples.length).toBeLessThan(347 * 16000);
        expect(Math.max(...samples.subarray(0, 1000))).toBeLessThanOrEqual(1);
        expect(Math.min(...samples.subarray(0, 1000))).toBeGreaterThanOrEqual(-1);
    });

    it('knows a cached model from a cold one, because that is what the allowance depends on', () => {
        const cacheDir = mkdtempSync(join(tmpdir(), 'model-cache-'));
        expect(modelIsCached(cacheDir, 'medium')).toBe(false);
        mkdirSync(join(cacheDir, ALIGNMENT_MODELS.medium), { recursive: true });
        writeFileSync(join(cacheDir, ALIGNMENT_MODELS.medium, 'model.onnx'), 'x');
        expect(modelIsCached(cacheDir, 'medium')).toBe(true);
        expect(modelIsCached(cacheDir, 'small')).toBe(false);
    });
});
