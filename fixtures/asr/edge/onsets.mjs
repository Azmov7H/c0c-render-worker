// Freeze the acoustic anchors once, from one transcript, so every model is measured
// against the same eight points in the same audio.
//   node fixtures/asr/edge/onsets.mjs whisper-base-words.json onsets.json
import { readFileSync, writeFileSync } from 'node:fs';
import { alignScriptToTranscript, normalizeWord } from '../../../dist/modules/audio/script-align.js';

const here = new URL('.', import.meta.url).pathname;
const transcript = JSON.parse(readFileSync(`${here}${process.argv[2] ?? 'whisper-base-words.json'}`, 'utf8'));
const outPath = `${here}${process.argv[3] ?? 'onsets.json'}`;
const script = JSON.parse(readFileSync(`${here}../script.json`, 'utf8')).words.slice(0, 120);
const edge = JSON.parse(readFileSync(`${here}words.json`, 'utf8'));

const pairs = [];
let p = 0;
for (let s = 0; s < script.length; s += 1) {
    const key = normalizeWord(script[s]);
    for (let q = p; q < edge.words.length; q += 1) {
        if (normalizeWord(edge.words[q].text) === key) { pairs.push({ s, q }); p = q + 1; break; }
    }
}
const aligned = alignScriptToTranscript(script, transcript.words, Math.max(edge.words.at(-1).endSec, transcript.total));

// Energy gate: 10 ms frames, quiet below 6% of peak, a silence is 12+ quiet frames.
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

const rows = [];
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
    rows.push({ scriptIndex: s, word: script[s], onsetSec: +onset.toFixed(2) });
}
writeFileSync(outPath, `${JSON.stringify({
    note: 'sentence-initial words, anchored to the first frame above 6% of peak after the nearest silence; the silence is chosen at the midpoint of the two estimates so neither source is favoured. Frozen from whisper-base so every model is measured against the same points.',
    audio: 'narration16k.wav',
    derivedFrom: transcript.model ?? 'unknown',
    onsets: rows,
}, null, 2)}\n`);
console.log(`${rows.length} onsets -> ${outPath}`);
