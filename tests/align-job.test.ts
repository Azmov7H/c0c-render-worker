import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
    OVERLAP_SEC,
    WINDOW_SEC,
    modelIsCached,
    readWav,
    readWavSamples,
    resampleTo16k,
    decodeWindows,
    alignmentProvenance,
} from '../src/modules/audio/align-job';
import { ALIGNMENT_MODELS } from '../src/modules/audio/transcribe';

describe('the alignment job', () => {
    it('decodes on the window and overlap the accuracy numbers were measured on', () => {
        expect(WINDOW_SEC).toBe(30);
        expect(OVERLAP_SEC).toBe(2);
    });

    it('reads a 16 kHz mono wav into samples whisper can take', () => {
        const { samples, durationSec } = readWavSamples('fixtures/asr/narration16k.wav');
        expect(durationSec).toBeCloseTo(345.99, 0);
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

describe('what the ad records about its alignment', () => {
    it('names the model that drew it and the reason it was not the one asked for', () => {
        expect(alignmentProvenance({ model: 'small', requested: 'medium', fallbackReason: 'medium download failed' })).toEqual({
            alignmentModel: 'small',
            alignmentModelReason: 'medium download failed',
        });
    });

    it('says the requested model when nothing went wrong', () => {
        expect(alignmentProvenance({ model: 'medium', requested: 'medium' })).toEqual({
            alignmentModel: 'medium',
            alignmentModelReason: 'requested medium',
        });
    });

    it('records no reason at all when the default model was the one asked for', () => {
        // A reason on screen reads as a degradation. A job that requested nothing and got the
        // default has nothing to explain, so the field is absent rather than filled with a label
        // that says the model was a fallback when it was the intended one.
        const provenance = alignmentProvenance({ model: 'medium' });
        expect(provenance.alignmentModel).toBe('medium');
        expect(provenance.alignmentModelReason).toBeUndefined();
        expect(Object.keys(provenance)).toEqual(['alignmentModel']);
    });

    it('still records the reason when the model really was a fallback', () => {
        expect(alignmentProvenance({ model: 'small', requested: 'medium', fallbackReason: 'medium: out of memory' })).toEqual({
            alignmentModel: 'small',
            alignmentModelReason: 'medium: out of memory',
        });
    });
});

/** A mono 16-bit PCM wav holding `seconds` of a sine at `hz`, written at `rate`. */
const writeWav = (rate: number, seconds: number, hz: number, channels = 1): string => {
    const frames = Math.round(rate * seconds);
    const data = Buffer.alloc(frames * channels * 2);
    for (let i = 0; i < frames; i += 1) {
        const value = Math.round(Math.sin((2 * Math.PI * hz * i) / rate) * 20000);
        for (let c = 0; c < channels; c += 1) data.writeInt16LE(value, (i * channels + c) * 2);
    }
    const header = Buffer.alloc(44);
    header.write('RIFF', 0, 'ascii');
    header.writeUInt32LE(36 + data.length, 4);
    header.write('WAVE', 8, 'ascii');
    header.write('fmt ', 12, 'ascii');
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(channels, 22);
    header.writeUInt32LE(rate, 24);
    header.writeUInt32LE(rate * channels * 2, 28);
    header.writeUInt16LE(channels * 2, 32);
    header.writeUInt16LE(16, 34);
    header.write('data', 36, 'ascii');
    header.writeUInt32LE(data.length, 40);
    const path = join(mkdtempSync(join(tmpdir(), 'wav-')), 'narration.wav');
    writeFileSync(path, Buffer.concat([header, data]));
    return path;
};

describe('the narration the job reads', () => {
    it('reads a 24 kHz file as the same length of audio, not 1.5x too long', () => {
        const path = writeWav(24000, 2, 440);
        const wav = readWav(path);
        expect(wav.sampleRate).toBe(24000);
        expect(wav.durationSec).toBeCloseTo(2, 3);
        const { samples, durationSec } = readWavSamples(path);
        // 2s at 16 kHz. The bug this replaces returned 48000 samples and called it 3s of audio.
        expect(samples.length).toBeCloseTo(32000, -2);
        expect(durationSec).toBeCloseTo(2, 3);
    });

    it('keeps the pitch when it resamples, so words are not heard slowed down', () => {
        const crossings = (samples: Float32Array) => {
            let count = 0;
            for (let i = 1; i < samples.length; i += 1) if ((samples[i - 1] < 0) !== (samples[i] < 0)) count += 1;
            return count;
        };
        const at24 = readWavSamples(writeWav(24000, 1, 440)).samples;
        const at44 = readWavSamples(writeWav(44100, 1, 440)).samples;
        // A 440 Hz tone crosses zero 880 times a second at any rate. Read as 16 kHz without
        // resampling, the 24 kHz file would cross 1320 times and the 44.1 kHz one 2426.
        for (const samples of [at24, at44]) {
            expect(samples.length).toBeCloseTo(16000, -2);
            expect(crossings(samples)).toBeGreaterThan(840);
            expect(crossings(samples)).toBeLessThan(920);
        }
    });

    it('refuses a stereo file instead of reading interleaved channels as one voice', () => {
        expect(() => readWavSamples(writeWav(16000, 1, 440, 2))).toThrow(/mono/);
    });

    it('refuses a file whose header it cannot trust', () => {
        const path = writeWav(16000, 1, 440);
        writeFileSync(path, Buffer.from('not a wav file at all'));
        expect(() => readWav(path)).toThrow(/RIFF/);
    });
});

describe('whether the model cache is really a cache', () => {
    const cache = () => mkdtempSync(join(tmpdir(), 'align-cache-'));
    const modelDir = (root: string) => join(root, ALIGNMENT_MODELS.medium);

    it('is a miss when the model directory does not exist', () => {
        expect(modelIsCached(cache(), 'medium')).toBe(false);
    });

    it('is a miss when the directory exists but the weights do not', () => {
        const root = cache();
        mkdirSync(join(modelDir(root), 'onnx'), { recursive: true });
        writeFileSync(join(modelDir(root), 'config.json'), '{}');
        // An interrupted download leaves exactly this behind. It used to read as a hit.
        expect(modelIsCached(root, 'medium')).toBe(false);
    });

    it('is a hit once the weights are on disk, at any depth the layout uses', () => {
        const root = cache();
        mkdirSync(join(modelDir(root), 'onnx'), { recursive: true });
        writeFileSync(join(modelDir(root), 'onnx', 'encoder_model_quantized.onnx'), 'weights');
        expect(modelIsCached(root, 'medium')).toBe(true);
    });

    it('does not mistake one model for another', () => {
        const root = cache();
        mkdirSync(join(modelDir(root), 'onnx'), { recursive: true });
        writeFileSync(join(modelDir(root), 'onnx', 'encoder_model_quantized.onnx'), 'weights');
        expect(modelIsCached(root, 'small')).toBe(false);
    });
});

describe('the anti-alias filter in front of the decimation', () => {
    /** RMS of the middle of a resampled tone, against the RMS of the tone it came from. */
    const survives = (hz: number, rate: number): number => {
        const seconds = 1;
        const input = new Float32Array(Math.round(rate * seconds));
        for (let i = 0; i < input.length; i += 1) input[i] = Math.sin((2 * Math.PI * hz * i) / rate);
        const out = resampleTo16k(input, rate);
        const rms = (values: Float32Array) => {
            const from = Math.round(values.length * 0.2);
            const to = Math.round(values.length * 0.8);
            let sum = 0;
            for (let i = from; i < to; i += 1) sum += values[i] * values[i];
            return Math.sqrt(sum / (to - from));
        };
        return rms(out) / rms(input);
    };

    it('passes the speech band untouched', () => {
        for (const hz of [300, 1000, 3000, 6000]) {
            const kept = survives(hz, 24000);
            console.log(`passband ${hz} Hz at 24 kHz: ${kept.toFixed(3)}`);
            expect(kept).toBeGreaterThan(0.9);
        }
    });

    it('does not fold anything above 8 kHz back into the speech band', () => {
        // The old box filter let a 10 kHz tone through at 0.433, which lands at 6 kHz in the output.
        for (const hz of [9000, 10000, 11000]) {
            const kept = survives(hz, 24000);
            console.log(`stopband ${hz} Hz at 24 kHz: ${kept.toFixed(4)}`);
            expect(kept).toBeLessThan(0.05);
        }
    });

    it('holds at 44.1 kHz too, where the ratio is 2.76 and not 1.5', () => {
        expect(survives(3000, 44100)).toBeGreaterThan(0.9);
        for (const hz of [9000, 12000, 15000]) {
            const kept = survives(hz, 44100);
            console.log(`stopband ${hz} Hz at 44.1 kHz: ${kept.toFixed(4)}`);
            expect(kept).toBeLessThan(0.05);
        }
    });
});

describe('the window loop and its deadline', () => {
    /** A clock the test drives, so a deadline can be crossed without waiting for a real decode. */
    const clock = (start: number, perWindow: number) => {
        let now = start;
        return {
            now: () => now,
            tick: () => {
                now += perWindow;
            },
        };
    };

    const counters = () => ({ loadMs: 0, decodeMs: 0, windows: 0, failedWindows: 0 });

    it('stops at its deadline instead of decoding the whole file', async () => {
        const time = clock(0, 60);
        let decoded = 0;
        const attempt = decodeWindows({
            durationSec: 300,
            ratePerSec: 2,
            deadlineAt: 100,
            counters: counters(),
            now: time.now,
            decodeWindow: async (from) => {
                decoded += 1;
                time.tick();
                return [{ text: `w${decoded}`, startSec: from, endSec: from + 1 }];
            },
        });
        await expect(attempt).rejects.toMatchObject({ failure: 'budget' });
        // Two windows fit inside 100; the third is refused before it decodes. Without the check this
        // runs all 11 windows of a 300s file and the abandoned model keeps the box.
        expect(decoded).toBe(2);
    });

    it('carries what the abandoned attempt spent on the error, not zeros', async () => {
        const time = clock(0, 60);
        const spent = counters();
        const attempt = decodeWindows({
            durationSec: 300,
            ratePerSec: 2,
            deadlineAt: 100,
            counters: spent,
            now: time.now,
            decodeWindow: async (from) => {
                time.tick();
                return [{ text: 'w', startSec: from, endSec: from + 1 }];
            },
        });
        await attempt.catch((error: { counters?: unknown }) => {
            // Two windows decoded and both were dropped by the plausibility gate on the way: what
            // matters is that the row says two windows and 120 ms, not four zeros.
            expect(error.counters).toEqual({ loadMs: 0, decodeMs: 120, windows: 2, failedWindows: 2 });
        });
        await expect(attempt).rejects.toMatchObject({ failure: 'budget' });
    });

    it('counts a window whose word count is nowhere near the script as failed and keeps going', async () => {
        const spent = counters();
        const got = await decodeWindows({
            durationSec: 56,
            ratePerSec: 2,
            deadlineAt: 1_000_000,
            now: () => 0,
            counters: spent,
            // The first window hears the words the script's own rate expects; the second hears none.
            decodeWindow: async (from) =>
                from === 0
                    ? Array.from({ length: 60 }, (_, i) => ({ text: `w${i}`, startSec: from + i * 0.5, endSec: from + i * 0.5 + 0.4 }))
                    : [],
        });
        expect(spent.windows).toBe(2);
        expect(spent.failedWindows).toBe(1);
        expect(got.words).toHaveLength(60);
    });
});

describe('progress follows the windows, not a model of them', () => {
    it('reports one step per decoded window with the real count', async () => {
        const seen: { done: number; windows: number; failedWindows: number }[] = [];
        const counters = { windows: 0, failedWindows: 0, decodeMs: 0, attempts: 0 } as unknown as Parameters<typeof decodeWindows>[0]['counters'];
        await decodeWindows({
            durationSec: 90,
            ratePerSec: 2,
            deadlineAt: Date.now() + 60_000,
            counters,
            decodeWindow: async () => [{ text: 'one', startSec: 0, endSec: 1 }],
            onWindow: (progress) => seen.push({ done: progress.done, windows: progress.windows, failedWindows: progress.failedWindows }),
        });
        // 90 s in 28 s steps is four windows, the last one short.
        expect(seen.map((p) => p.done)).toEqual([1, 2, 3, 4]);
        expect(seen.every((p) => p.windows === 4)).toBe(true);
    });
});
