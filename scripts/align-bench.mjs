/**
 * Run the alignment job on the real fixture and print what it cost.
 *
 * This is the measurement, not a benchmark harness: it calls the same `runAlignmentJob` the render
 * path calls, on the same 346s Egyptian-Arabic fixture the accuracy numbers came from. It prints
 * one JSON object per run so two runs (cold cache, warm cache) can be compared line by line.
 */
import { readFileSync, mkdirSync } from 'node:fs';
import { runAlignmentJob } from '../dist/modules/audio/align-job.js';

const script = JSON.parse(readFileSync('fixtures/asr/script.json', 'utf8'));
const cacheDir = process.env.MODEL_CACHE ?? '.model-cache';
mkdirSync(cacheDir, { recursive: true });
const model = process.env.ALIGN_MODEL ?? 'medium';
const started = Date.now();

const result = await runAlignmentJob({
    audioPath: 'fixtures/asr/narration16k.wav',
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
