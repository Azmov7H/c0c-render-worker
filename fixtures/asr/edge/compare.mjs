// Rebuild comparison.json from the committed inputs.
//   npm run build && node fixtures/asr/edge/compare.mjs
// Inputs: words.json (Edge WordBoundary offsets), whisper-base-words.json (local transcript),
//         narration16k.wav (the same audio both were measured against).
// The alignment is the worker's own script->transcript aligner, not a copy of it.
import { readFileSync, writeFileSync } from 'node:fs';
import { alignScriptToTranscript, normalizeWord } from '../../../dist/modules/audio/script-align.js';

const here = new URL('.', import.meta.url).pathname;
const script = JSON.parse(readFileSync(`${here}../script.json`, 'utf8')).words.slice(0, 120);
const edge = JSON.parse(readFileSync(`${here}words.json`, 'utf8'));
const whisper = JSON.parse(readFileSync(`${here}whisper-base-words.json`, 'utf8'));

// Pair script words to provider words in order, by normalised text.
const pairs = [];
let p = 0;
for (let s = 0; s < script.length; s += 1) {
    const key = normalizeWord(script[s]);
    for (let q = p; q < edge.words.length; q += 1) {
        if (normalizeWord(edge.words[q].text) === key) { pairs.push({ s, q }); p = q + 1; break; }
    }
}
const aligned = alignScriptToTranscript(script, whisper.words, Math.max(edge.words.at(-1).endSec, whisper.total));

const diffs = [];
for (const { s, q } of pairs) {
    const w = aligned.words[s];
    if (w.source === 'transcript') diffs.push(w.startSec - edge.words[q].startSec);
}
// Gaps: runs of script words the timeline never places, measured as the stretch of
// audio between the last placed word before the run and the first placed word after it.
const holes = (timeline) => {
    const out = [];
    let i = 0;
    while (i < timeline.length) {
        if (timeline[i].source === 'transcript') { i += 1; continue; }
        const start = i;
        while (i < timeline.length && timeline[i].source !== 'transcript') i += 1;
        const before = timeline[start - 1]?.endSec ?? 0;
        const after = timeline[i]?.startSec ?? timeline.at(-1).endSec;
        out.push({ words: i - start, fromSec: +before.toFixed(2), toSec: +after.toFixed(2), sec: +(after - before).toFixed(2) });
    }
    return out;
};
const alignedHoles = holes(aligned.words);
const providerHoles = holes(edge.words.map((w) => ({ source: 'transcript', startSec: w.startSec, endSec: w.endSec })));

const abs = diffs.map(Math.abs).sort((a, b) => a - b);
const signed = [...diffs].sort((a, b) => a - b);
const at = (arr, f) => arr[Math.min(arr.length - 1, Math.floor(arr.length * f))];

// Acoustic anchor: energy gate, 10 ms frames, 6% of peak. A sentence-initial word is
// anchored to the silence end nearest the midpoint of the two estimates, so neither
// source is favoured by the choice of anchor.
const buf = readFileSync(`${here}narration16k.wav`);
const pcm = new Int16Array(buf.buffer, buf.byteOffset + 44, (buf.length - 44) / 2);
const frames = [];
for (let i = 0; i + 160 <= pcm.length; i += 160) {
    let sum = 0;
    for (let k = 0; k < 160; k += 1) { const v = pcm[i + k] / 32768; sum += v * v; }
    frames.push(Math.sqrt(sum / 160));
}
const peak = Math.max(...frames);
const loud = frames.map((r) => r > peak * 0.06);
const silences = [];
let run = -1;
for (let i = 0; i < loud.length; i += 1) {
    if (!loud[i]) { if (run < 0) run = i; }
    else if (run >= 0) { if (i - run >= 12) silences.push({ from: run * 0.01, to: i * 0.01 }); run = -1; }
}
const onsets = [];
for (const { s, q } of pairs) {
    if (s === 0 || !/[.!?؟]$/.test(script[s - 1])) continue;
    const w = aligned.words[s];
    if (w.source !== 'transcript') continue;
    const pStart = edge.words[q].startSec;
    const mid = (pStart + w.startSec) / 2;
    let anchor = null;
    for (const x of silences) {
        if (Math.abs(x.to - mid) <= 0.45 && (!anchor || Math.abs(x.to - mid) < Math.abs(anchor.to - mid))) anchor = x;
    }
    if (!anchor) continue;
    let onset = anchor.to;
    for (let t = anchor.to; t < anchor.to + 0.3; t += 0.01) { if (loud[Math.round(t / 0.01)]) { onset = t; break; } }
    onsets.push({ word: script[s], onset, providerMs: Math.round((pStart - onset) * 1000), alignedMs: Math.round((w.startSec - onset) * 1000) });
}
const medAbs = (a) => { const v = a.map(Math.abs).sort((x, y) => x - y); return v.length ? Math.round(v[Math.floor(v.length / 2)]) : null; };
const mean = (a) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null);

const out = {
    generatedAt: new Date().toISOString(),
    question: 'does script->transcript alignment beat Edge TTS provider word boundaries on the same narration?',
    fixture: {
        script: 'fixtures/asr/script.json, first 120 words',
        provider: 'edge-tts ar-EG-SalmaNeural, boundary=WordBoundary',
        audio: 'narration16k.wav (from narration.mp3), 72.60s, 16kHz mono',
        transcript: whisper.model ?? 'unknown',
    },
    coverage: {
        providerWords: edge.words.length,
        providerCoveragePct: +((edge.words.length / script.length) * 100).toFixed(2),
        transcriptWords: whisper.words.length,
        alignedCoveragePct: +((aligned.coverage ?? 0) * 100).toFixed(2),
        pairedWords: diffs.length,
    },
    gaps: {
        note: 'runs of script words the timeline never places; sec is the audio stretch between the placed words either side',
        alignedGapCount: alignedHoles.length,
        alignedWorstHoleSec: alignedHoles.length ? Math.max(...alignedHoles.map((h) => h.sec)) : 0,
        alignedHoles: alignedHoles.slice(0, 10),
        providerGapCount: providerHoles.length,
        providerWorstHoleSec: providerHoles.length ? Math.max(...providerHoles.map((h) => h.sec)) : 0,
    },
    wordForWord: {
        note: 'aligned start minus provider start, on words both placed',
        medianMs: Math.round(at(signed, 0.5) * 1000),
        p10Ms: Math.round(at(signed, 0.1) * 1000),
        p90Ms: Math.round(at(signed, 0.9) * 1000),
        absMedianMs: Math.round(at(abs, 0.5) * 1000),
        absP90Ms: Math.round(at(abs, 0.9) * 1000),
        absMaxMs: Math.round(abs.at(-1) * 1000),
        within100Pct: +((abs.filter((d) => d <= 0.1).length / abs.length) * 100).toFixed(1),
        within250Pct: +((abs.filter((d) => d <= 0.25).length / abs.length) * 100).toFixed(1),
    },
    acousticAnchor: {
        note: 'sentence-initial words vs first frame above 6% of peak after the nearest silence; anchor chosen at the midpoint of the two estimates',
        sentences: onsets.length,
        rows: onsets,
        providerMedianAbsMs: medAbs(onsets.map((r) => r.providerMs)),
        alignedMedianAbsMs: medAbs(onsets.map((r) => r.alignedMs)),
        providerMeanSignedMs: mean(onsets.map((r) => r.providerMs)),
        alignedMeanSignedMs: mean(onsets.map((r) => r.alignedMs)),
    },
    caveats: [
        'whisper-base ran locally (2GB box); small and medium died with exit 137, so the shipped model was not measured here',
        'one synthetic single-voice narration, 120 words, 8 usable acoustic anchors',
        'the energy-gate anchor fires after the true onset, which flatters the later (aligned) estimate',
        'provider times are Edge WordBoundary offsets; no other provider emits words',
    ],
};
writeFileSync(`${here}comparison.json`, `${JSON.stringify(out, null, 2)}\n`);
console.log(JSON.stringify(out.coverage), JSON.stringify(out.wordForWord), JSON.stringify({ sentences: out.acousticAnchor.sentences, p: out.acousticAnchor.providerMedianAbsMs, a: out.acousticAnchor.alignedMedianAbsMs }));
