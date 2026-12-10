/**
 * Turn whisper.cpp's per-window VTT output into the same arm file the in-process arms write.
 *
 * Same dedupe rule and same aligner, so a whisper.cpp arm and a transformers arm are read the same
 * way: coverage, gap shape, and the variants that test matching rules against the stored transcript.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { alignScriptToTranscript } from '../dist/modules/audio/script-align.js';
import { sentencesOf, alignVariant } from './asr-align-variants.mjs';

const ARM = process.env.ASR_ARM ?? 'cpp';
const DIR = process.env.CPP_OUT ?? '/tmp/cpp';
const WIN_DIR = process.env.WIN_DIR ?? '/tmp/wins';
const MODEL = process.env.CPP_MODEL_LABEL ?? 'whisper.cpp';
const PROMPT = String(process.env.CPP_PROMPT ?? '') === '1';
const script = JSON.parse(readFileSync('fixtures/asr/script.json', 'utf8'));
const windows = JSON.parse(readFileSync(`${WIN_DIR}/windows.json`, 'utf8'));

const parseTimestamp = (text) => {
    const [h, m, rest] = text.trim().split(':');
    return Number(h) * 3600 + Number(m) * 60 + Number(rest);
};

const words = [];
let missing = 0;
let rawSample = null;
for (const window of windows.starts) {
    const jsonFile = `${DIR}/${window.name}.json`;
    if (!existsSync(jsonFile)) { missing += 1; continue; }
    const raw = readFileSync(jsonFile, 'utf8');
    if (!rawSample) rawSample = raw.slice(0, 600);
    const parsed = JSON.parse(raw);
    const segments = parsed.transcription ?? [];
    if (!segments.length) { missing += 1; continue; }
    for (const segment of segments) {
        const tokens = segment.tokens ?? [];
        if (!tokens.length) {
            const text = String(segment.text ?? '').trim();
            if (!text) continue;
            // Times are absolute: whisper.cpp adds the seek offset to every segment it reports.
            words.push({ text, startSec: segment.offsets.from / 1000, endSec: segment.offsets.to / 1000 });
            continue;
        }
        // A word starts where the token text starts with a space, which is how the tokenizer marks a
        // word boundary; everything else continues the word. Times come from the tokens that carry
        // them, so a word takes the span of the tokens that make it up.
        let current = null;
        const flush = () => {
            if (!current) return;
            const text = current.text.trim();
            if (text) words.push({ text, startSec: current.from, endSec: current.to });
            current = null;
        };
        for (const token of tokens) {
            const text = String(token.text ?? '');
            if (!text || /^\[/.test(text.trim())) continue;
            const hasLetters = /[\p{L}\p{N}]/u.test(text);
            const startsWord = /^\s/.test(text) && hasLetters;
            const from = token.offsets ? token.offsets.from / 1000 : null;
            const to = token.offsets ? token.offsets.to / 1000 : null;
            if (!current || startsWord) {
                flush();
                if (!hasLetters && !current) continue;
                current = { text, from, to };
            } else {
                current.text += text;
                if (to !== null) current.to = to;
            }
        }
        flush();
    }
}
words.sort((a, b) => a.startSec - b.startSec);
const deduped = words.filter((word, index) => {
    const prev = words[index - 1];
    return !(prev && prev.text.trim() === word.text.trim() && Math.abs(word.startSec - prev.startSec) < 0.4);
});

const total = script.durationSec;
const result = alignScriptToTranscript(script.words, deduped, total);
const variants = [
    alignVariant(script.words, deduped, total, { tolerance: 'strict', adopt: false }),
    alignVariant(script.words, deduped, total, { tolerance: 'strict', adopt: true }),
    alignVariant(script.words, deduped, total, { tolerance: 'loose4', adopt: false }),
    alignVariant(script.words, deduped, total, { tolerance: 'loose4', adopt: true }),
];
const sizes = result.gaps.map((gap) => gap.words).sort((a, b) => a - b);
const hist = {};
for (const size of sizes) hist[size] = (hist[size] ?? 0) + 1;
const worst = result.gaps
    .map((gap) => ({ ...gap, span: Number((gap.toSec - gap.fromSec).toFixed(2)) }))
    .sort((a, b) => b.span - a.span)
    .slice(0, 5);
const sentences = sentencesOf(script.words);
const touched = sentences.filter((s) => result.gaps.some((g) => g.fromWord + g.words - 1 >= s.from && g.fromWord <= s.to));
const moved = sentences.filter((s) => result.gaps.some((g) => g.fromWord + g.words - 1 >= s.from && g.fromWord <= s.to && g.toSec - g.fromSec > 0.5));

const pass = {
    label: ARM,
    words: deduped.length,
    failed: [],
    retried: 0,
    decodeMs: Number(process.env.CPP_DECODE_MS ?? 0),
    wallMs: Number(process.env.CPP_DECODE_MS ?? 0),
    rtf: Number((Number(process.env.CPP_DECODE_MS ?? 0) / (total * 1000)).toFixed(4)),
    rtfWall: Number((Number(process.env.CPP_DECODE_MS ?? 0) / (total * 1000)).toFixed(4)),
    coverage: result.coverage,
    gaps: { count: result.gaps.length, histogram: hist, largest: sizes.slice(-5).reverse(), worst },
    sentences: { total: sentences.length, withGap: touched.length, gapOverHalfSecond: moved.length },
    variants,
    transcript: deduped.map((w) => ({ t: w.text.trim(), s: Number(w.startSec.toFixed(2)), e: Number(w.endSec.toFixed(2)) })),
};

mkdirSync('fixtures/asr/arms', { recursive: true });
writeFileSync(`fixtures/asr/arms/${ARM}.json`, JSON.stringify({
    arm: ARM,
    model: MODEL,
    packageVersion: 'whisper.cpp',
    window: { win: windows.win, overlap: windows.overlap, step: windows.step, prompt: PROMPT, missingWindows: missing, rawSample },
    fixture: 'fixtures/asr/narration16k.wav',
    durationSec: total,
    scriptWords: script.words.length,
    loadMs: 0,
    diagnostics,
    passes: [pass],
}, null, 1));
console.log(`ARM ${ARM} model=${MODEL} prompt=${PROMPT} words=${deduped.length} missingWindows=${missing} coverage=${(result.coverage * 100).toFixed(2)}% gaps=${result.gaps.length} rtf=${pass.rtf}`);
for (const v of variants) console.log(`VARIANT ${ARM} ${v.tolerance} adopt=${v.adopt} coverage=${(v.coverage * 100).toFixed(2)}% adopted=${v.adopted} maxGap=${v.maxGapSec}s`);
