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
for (const window of windows.starts) {
    const jsonFile = `${DIR}/${window.name}.json`;
    const vttFile = `${DIR}/${window.name}.vtt`;
    if (existsSync(jsonFile)) {
        // whisper.cpp's JSON offsets are milliseconds. Preferred over VTT because a cue's text and
        // its times cannot drift apart in the same record.
        const parsed = JSON.parse(readFileSync(jsonFile, 'utf8'));
        for (const segment of parsed.transcription ?? []) {
            const text = String(segment.text ?? '').trim();
            if (!text || /^\[.*\]$/.test(text)) continue;
            words.push({ text, startSec: window.start + segment.offsets.from / 1000, endSec: window.start + segment.offsets.to / 1000 });
        }
        continue;
    }
    if (!existsSync(vttFile)) { missing += 1; continue; }
    const lines = readFileSync(vttFile, 'utf8').split('\n');
    for (let index = 0; index < lines.length; index += 1) {
        if (!lines[index].includes('-->')) continue;
        const [from, to] = lines[index].split('-->').map(parseTimestamp);
        const text = (lines[index + 1] ?? '').trim();
        if (!text) continue;
        if (/^\[.*\]$/.test(text)) continue;
        words.push({ text, startSec: window.start + from, endSec: window.start + to });
    }
}

// Whatever went wrong, it has to be readable from the repository: job logs need a token, the
// committed file does not.
const diagnostics = (() => {
    const file = process.env.CPP_LOG;
    if (!file || !existsSync(file)) return null;
    const text = readFileSync(file, 'utf8');
    return { bytes: text.length, head: text.slice(0, 1200), tail: text.slice(-1200) };
})();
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
    window: { win: windows.win, overlap: windows.overlap, step: windows.step, prompt: PROMPT, missingWindows: missing },
    fixture: 'fixtures/asr/narration16k.wav',
    durationSec: total,
    scriptWords: script.words.length,
    loadMs: 0,
    diagnostics,
    passes: [pass],
}, null, 1));
console.log(`ARM ${ARM} model=${MODEL} prompt=${PROMPT} words=${deduped.length} missingWindows=${missing} coverage=${(result.coverage * 100).toFixed(2)}% gaps=${result.gaps.length} rtf=${pass.rtf}`);
for (const v of variants) console.log(`VARIANT ${ARM} ${v.tolerance} adopt=${v.adopt} coverage=${(v.coverage * 100).toFixed(2)}% adopted=${v.adopted} maxGap=${v.maxGapSec}s`);
