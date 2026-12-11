/**
 * What the alignment costs the process that asked for it.
 *
 * The render job holds Chromium and FFmpeg in the same 16 GB runner and the same 45-minute job, so
 * the question is not what alignment peaks at, it is what is left of the process afterwards. This
 * runs the job through the child boundary and reports both peaks: the child's own (from its maxRSS)
 * and the parent's while the child was alive and after it exited. If the parent's peak is anywhere
 * near the child's, the model never left and medium cannot be the default.
 */
import { readFileSync } from 'node:fs';

import { runAlignmentInOwnProcess } from '../dist/modules/audio/align-process.js';

const script = JSON.parse(readFileSync('fixtures/asr/script.json', 'utf8'));
const cacheDir = process.env.MODEL_CACHE ?? '.model-cache';
const model = process.env.ALIGN_MODEL ?? 'medium';
const audioPath = process.env.ALIGN_AUDIO ?? 'fixtures/asr/narration16k.wav';

let parentPeakMb = 0;
const sampler = setInterval(() => {
    parentPeakMb = Math.max(parentPeakMb, process.memoryUsage().rss / 1024 / 1024);
}, 200);

const started = Date.now();
const result = await runAlignmentInOwnProcess(
    { audioPath, scriptWords: script.words, cacheDir, model, budgetMs: 900_000 },
    { timeoutMs: 900_000 }
);
clearInterval(sampler);
const afterExitMb = process.memoryUsage().rss / 1024 / 1024;

console.log(
    'ALIGNPEAK ' +
        JSON.stringify({
            audio: audioPath,
            model: result.model,
            childPeakRssMb: result.peakRssMb,
            parentPeakRssMbDuringChild: Math.round(parentPeakMb),
            parentRssMbAfterExit: Math.round(afterExitMb),
            childWallMs: result.wallMs,
            parentWallMs: Date.now() - started,
            coverage: Number((result.alignment.coverage * 100).toFixed(2)),
        })
);
