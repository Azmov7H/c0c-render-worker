// Compare one transcript's alignment against the provider's own word boundaries.
//   node fixtures/asr/edge/compare.mjs whisper-base-words.json comparison-base.json
// Needs `npm run build` first: the alignment is the worker's own aligner, not a copy.
// Inputs: words.json (Edge WordBoundary offsets), onsets.json (frozen acoustic anchors),
//         ../script.json (the 120 words spoken), narration.mp3 (the audio, for the anchors).
import { readFileSync, writeFileSync } from 'node:fs';
import { alignScriptToTranscript, normalizeWord } from '../../../dist/modules/audio/script-align.js';

const here = new URL('.', import.meta.url).pathname;
const transcriptPath = process.argv[2] ?? 'whisper-base-words.json';
const outPath = process.argv[3] ?? 'comparison.json';
const script = JSON.parse(readFileSync(`${here}../script.json`, 'utf8')).words.slice(0, 120);
const edge = JSON.parse(readFileSync(`${here}words.json`, 'utf8'));
const whisper = JSON.parse(readFileSync(`${here}${transcriptPath}`, 'utf8'));
const frozen = JSON.parse(readFileSync(`${here}onsets.json`, 'utf8'));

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
const abs = diffs.map(Math.abs).sort((a, b) => a - b);
const signed = [...diffs].sort((a, b) => a - b);
const at = (arr, f) => arr[Math.min(arr.length - 1, Math.floor(arr.length * f))];

// Gaps: runs of script words the timeline never places, measured as the audio stretch
// between the last placed word before the run and the first placed word after it.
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

// Acoustic: the same frozen onsets for every model.
const onsets = frozen.onsets.map((o) => {
    const w = aligned.words[o.scriptIndex];
    const providerStart = pairs.find((x) => x.s === o.scriptIndex);
    return {
        word: o.word,
        onsetSec: o.onsetSec,
        providerMs: providerStart ? Math.round((edge.words[providerStart.q].startSec - o.onsetSec) * 1000) : null,
        alignedMs: w?.source === 'transcript' ? Math.round((w.startSec - o.onsetSec) * 1000) : null,
    };
});
const placed = onsets.filter((o) => o.alignedMs !== null);
const medAbs = (a) => { const v = a.map(Math.abs).sort((x, y) => x - y); return v.length ? Math.round(v[Math.floor(v.length / 2)]) : null; };
const mean = (a) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null);

const out = {
    generatedAt: new Date().toISOString(),
    question: 'does script->transcript alignment beat Edge TTS provider word boundaries on the same narration?',
    fixture: {
        script: 'fixtures/asr/script.json, first 120 words',
        provider: 'edge-tts ar-EG-SalmaNeural, boundary=WordBoundary',
        audio: 'narration.mp3, 72.60s, decoded to 16kHz mono',
        transcript: whisper.model ?? 'unknown',
        decodeRtf: whisper.rtf ?? null,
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
        alignedHoles,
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
        note: 'frozen sentence-initial onsets, same eight for every model; offsets are start minus first frame above 6% of peak after the nearest silence',
        sentences: onsets.length,
        placed: placed.length,
        rows: onsets,
        providerMedianAbsMs: medAbs(placed.map((r) => r.providerMs)),
        alignedMedianAbsMs: medAbs(placed.map((r) => r.alignedMs)),
        providerMeanSignedMs: mean(placed.map((r) => r.providerMs)),
        alignedMeanSignedMs: mean(placed.map((r) => r.alignedMs)),
    },
    caveats: [
        'one synthetic single-voice narration, 120 words, 8 acoustic anchors',
        'the energy-gate anchor fires after the true onset, which flatters the later (aligned) estimate',
        'provider times are Edge WordBoundary offsets; no other provider emits words',
    ],
};
writeFileSync(`${here}${outPath}`, `${JSON.stringify(out, null, 2)}\n`);
console.log(`${out.fixture.transcript}: coverage ${out.coverage.alignedCoveragePct}%, gaps ${out.gaps.alignedGapCount} worst ${out.gaps.alignedWorstHoleSec}s, bias median ${out.wordForWord.medianMs}ms (p10 ${out.wordForWord.p10Ms}, p90 ${out.wordForWord.p90Ms}), onset ${out.acousticAnchor.placed}/${out.acousticAnchor.sentences} provider ${out.acousticAnchor.providerMedianAbsMs}ms aligned ${out.acousticAnchor.alignedMedianAbsMs}ms`);
