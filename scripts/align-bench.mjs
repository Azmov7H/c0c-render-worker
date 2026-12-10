/**
 * Run the alignment job on the real fixture and print what it cost.
 *
 * This is the measurement, not a benchmark harness: it calls the same `runAlignmentJob` the render
 * path calls, on the same 346s Egyptian-Arabic fixture the accuracy numbers came from. It prints
 * one JSON object per run so two runs (cold cache, warm cache) can be compared line by line.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { readWav, runAlignmentJob } from '../dist/modules/audio/align-job.js';

const script = JSON.parse(readFileSync('fixtures/asr/script.json', 'utf8'));
const cacheDir = process.env.MODEL_CACHE ?? '.model-cache';
mkdirSync(cacheDir, { recursive: true });
const model = process.env.ALIGN_MODEL ?? 'medium';

/**
 * The same narration re-encoded at 24 kHz. Production audio arrives at 22050, 24000 or 44100 Hz, and
 * the 16 kHz fixture alone could not tell a header bug from a correct read. Identical samples, a
 * different declared rate, so the coverage figure has to come out the same: anything else is the
 * reader mistaking the rate for the content.
 */
const writeWav = (samples, rate, path) => {
    const data = Buffer.alloc(samples.length * 2);
    for (let i = 0; i < samples.length; i += 1) {
        data.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767))), i * 2);
    }
    const header = Buffer.alloc(44);
    header.write('RIFF', 0, 'ascii');
    header.writeUInt32LE(36 + data.length, 4);
    header.write('WAVE', 8, 'ascii');
    header.write('fmt ', 12, 'ascii');
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(1, 22);
    header.writeUInt32LE(rate, 24);
    header.writeUInt32LE(rate * 2, 28);
    header.writeUInt16LE(2, 32);
    header.writeUInt16LE(16, 34);
    header.write('data', 36, 'ascii');
    header.writeUInt32LE(data.length, 40);
    writeFileSync(path, Buffer.concat([header, data]));
};

const at24k = () => {
    const { samples, sampleRate } = readWav('fixtures/asr/narration16k.wav');
    const ratio = 24000 / sampleRate;
    const out = new Float32Array(Math.floor(samples.length * ratio));
    for (let i = 0; i < out.length; i += 1) {
        const at = i / ratio;
        const left = Math.floor(at);
        const right = Math.min(samples.length - 1, left + 1);
        out[i] = samples[left] + (samples[right] - samples[left]) * (at - left);
    }
    const path = join(tmpdir(), 'narration24k.wav');
    writeWav(out, 24000, path);
    return path;
};

const fixtures = [
    { file: 'narration16k.wav', audioPath: 'fixtures/asr/narration16k.wav' },
    { file: 'narration24k.wav', audioPath: at24k() },
];

for (const fixture of fixtures) {
    const started = Date.now();
    const result = await runAlignmentJob({
        audioPath: fixture.audioPath,
        scriptWords: script.words,
        durationSec: script.durationSec,
        cacheDir,
        model,
        budgetMs: Number(process.env.ALIGN_BUDGET_MS ?? 600_000),
    });

    const gaps = result.alignment.gaps;
    console.log(
        'BENCH ' +
            JSON.stringify({
                file: fixture.file,
                model: result.model,
                requested: result.requested ?? null,
                fallbackReason: result.fallbackReason ?? null,
                cache: result.cache,
                loadMs: result.loadMs,
                decodeMs: result.decodeMs,
                wallMs: result.wallMs,
                processWallMs: Date.now() - started,
                peakRssMb: result.peakRssMb,
                windows: result.windows,
                failedWindows: result.failedWindows,
                coverage: Number((result.alignment.coverage * 100).toFixed(2)),
                gaps: gaps.length,
                totalGapSec: Number(gaps.reduce((sum, gap) => sum + (gap.toSec - gap.fromSec), 0).toFixed(1)),
                maxGapSec: Number(gaps.reduce((max, gap) => Math.max(max, gap.toSec - gap.fromSec), 0).toFixed(2)),
            })
    );
}
