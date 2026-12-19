/**
 * Align the sky ad's narration once, on the runner, and write the times the plan can be cut from.
 *
 * The ad stores no word timings until a render runs, so the plan is cut from a guess. This runs the
 * same alignment the render path runs and writes the result as a file, so a plan can be cut from
 * measured words without a render.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

import { alignNarrationForRender, scriptWordsOf } from '../dist/modules/audio/align-for-render.js';

const src = JSON.parse(readFileSync('fixtures/asr/sky-script.json', 'utf8'));
const response = await fetch(src.audioUrl);
if (!response.ok) throw new Error(`audio fetch failed: ${response.status}`);
const audioPath = '/tmp/sky.wav';
writeFileSync(audioPath, Buffer.from(await response.arrayBuffer()));
mkdirSync('.model-cache', { recursive: true });

const segments = src.segments;
const alignment = await alignNarrationForRender({
    narrationPath: audioPath,
    segments,
    cacheDir: '.model-cache',
    budgetMs: 900_000,
    model: process.env.ALIGN_MODEL ?? 'small',
    language: 'ar',
    audioSec: src.durationSec,
});
if (!alignment) throw new Error('no alignment');

const words = scriptWordsOf(segments);
let cursor = 0;
const timed = segments.map((segment) => {
    const count = String(segment.text ?? '').split(/\s+/).filter(Boolean).length;
    const first = alignment.wordTimings[cursor];
    const last = alignment.wordTimings[Math.min(cursor + count - 1, alignment.wordTimings.length - 1)];
    cursor += count;
    return {
        startSec: first ? first.startSec : 0,
        endSec: last ? last.endSec : 0,
        text: segment.text,
    };
});

writeFileSync(
    'fixtures/asr/sky-timings.json',
    JSON.stringify(
        {
            coverage: alignment.coverage,
            durationSec: src.durationSec,
            scriptWords: words.length,
            segments: timed,
            wordTimings: alignment.wordTimings,
        },
        null,
        1
    )
);
console.log('ALIGNED words', alignment.wordTimings.length, 'script', words.length, 'coverage', alignment.coverage);
