/**
 * Measure how well a transcriber can place the script on a real narration.
 *
 * One run measures one arm. An arm is a (model, window overlap, retry offsets) choice; the arm's
 * name, its parameters and its full transcript all go into the result file, so the aligner can be
 * re-run over a stored transcript without paying for the decode again, and two arms can be compared
 * on the same footing.
 *
 * Audio is decoded in fixed windows with an overlap, each window decoded on its own so no decoder
 * state carries across the file. Every window is validated against the script's own word rate before
 * it is accepted, and a window that fails is retried at shifted offsets before being reported.
 *
 * The result file also carries `variants`: the same stored transcript aligned under different
 * matching rules. That separates two questions that coverage alone mixes up - what the transcriber
 * heard, and what the aligner was willing to accept as the same word.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { pipeline } from '@huggingface/transformers';
import { alignScriptToTranscript } from '../dist/modules/audio/script-align.js';
import { sentencesOf, alignVariant } from './asr-align-variants.mjs';

const ARM = process.env.ASR_ARM ?? 'baseline';
const WAV = 'fixtures/asr/narration16k.wav';
const SCRIPT = JSON.parse(readFileSync('fixtures/asr/script.json', 'utf8'));
const TOTAL = SCRIPT.durationSec;
const RATE = SCRIPT.words.length / TOTAL;
const WIN = Number(process.env.ASR_WIN ?? 30);
const OVERLAP = Number(process.env.ASR_OVERLAP ?? 2);
const STEP = Math.max(1, WIN - OVERLAP);
const RETRY_OFFSETS = String(process.env.ASR_RETRY_OFFSETS ?? '4,-4,8')
    .split(',')
    .map((value) => Number(value.trim()))
    .filter((value) => Number.isFinite(value));
const MODEL = process.env.ASR_MODEL ?? 'Xenova/whisper-small';
const OUT = process.env.ASR_OUT ?? 'fixtures/asr/eval-result.json';
const SKIP_PROBE = String(process.env.ASR_SKIP_PROBE ?? '') === '1';
const PACKAGE = (() => {
    try {
        return JSON.parse(readFileSync('node_modules/@huggingface/transformers/package.json', 'utf8')).version;
    } catch {
        return 'unknown';
    }
})();

const buf = readFileSync(WAV);
const pcm = new Int16Array(buf.buffer, buf.byteOffset + 44, (buf.length - 44) / 2);
const rate = 16000;

const startedAt = Date.now();
const asr = await pipeline('automatic-speech-recognition', MODEL, { dtype: 'q8' });
const loadMs = Date.now() - startedAt;
console.log(`ARM ${ARM} model=${MODEL} win=${WIN} overlap=${OVERLAP} step=${STEP} retries=${RETRY_OFFSETS.join(',')} loaded in ${loadMs}ms`);

const OPTIONS = {
    language: 'ar',
    task: 'transcribe',
    return_timestamps: 'word',
    chunk_length_s: 30,
    stride_length_s: 0,
};
let loggedOptions = false;

const decode = async (from, dur, extra = {}) => {
    const a = Math.max(0, Math.floor(from * rate));
    const b = Math.min(pcm.length, Math.floor((from + dur) * rate));
    const audio = Float32Array.from(pcm.subarray(a, b), (v) => v / 32768);
    const t0 = Date.now();
    const options = { ...OPTIONS, ...extra };
    if (!loggedOptions) {
        loggedOptions = true;
        console.log(`OPTIONS ${JSON.stringify(Object.keys(options))} values=${JSON.stringify(options)}`);
    }
    const out = await asr(audio, options);
    const ms = Date.now() - t0;
    const words = (out.chunks ?? []).map((c) => ({
        text: String(c.text),
        startSec: from + c.timestamp[0],
        endSec: from + (c.timestamp[1] ?? c.timestamp[0]),
    }));
    return { words, ms, text: out.text };
};

const plausible = (words, dur) => {
    const expected = RATE * dur;
    return words.length >= expected * 0.35 && words.length <= expected * 2.2;
};

const scriptPrompt = (from, dur) => {
    const first = Math.floor(from * RATE);
    const count = Math.ceil(dur * RATE);
    return SCRIPT.words.slice(Math.max(0, first - 2), first + count + 2).join(' ');
};

const sentences = sentencesOf(SCRIPT.words);

const runPass = async (label) => {
    const kept = [];
    const failed = [];
    let decodeMs = 0;
    let retried = 0;
    const t0 = Date.now();
    for (let start = 0; start < TOTAL; start += STEP) {
        const dur = Math.min(WIN, TOTAL - start);
        let attempt = await decode(start, dur);
        decodeMs += attempt.ms;
        let ok = plausible(attempt.words, dur);
        for (const shift of RETRY_OFFSETS) {
            if (ok) break;
            retried += 1;
            const alt = await decode(Math.max(0, start + shift), dur);
            decodeMs += alt.ms;
            if (plausible(alt.words, dur)) { attempt = alt; ok = true; }
        }
        if (!ok) { failed.push(start); continue; }
        kept.push(...attempt.words);
    }
    kept.sort((a, b) => a.startSec - b.startSec);
    const deduped = kept.filter((word, index) => {
        const prev = kept[index - 1];
        return !(prev && prev.text.trim() === word.text.trim() && Math.abs(word.startSec - prev.startSec) < 0.4);
    });
    const wallMs = Date.now() - t0;
    const result = alignScriptToTranscript(SCRIPT.words, deduped, TOTAL);
    console.log(`PASS ${label} words=${deduped.length} failedWindows=${failed.length}@${failed.join(',')} retried=${retried} coverage=${(result.coverage * 100).toFixed(2)}% gaps=${result.gaps.length} interpolated=${result.gaps.reduce((s, g) => s + g.words, 0)} decodeMs=${decodeMs} wallMs=${wallMs} rtf=${(decodeMs / (TOTAL * 1000)).toFixed(3)}`);

    const sizes = result.gaps.map((gap) => gap.words).sort((a, b) => a - b);
    const hist = {};
    for (const size of sizes) hist[size] = (hist[size] ?? 0) + 1;
    const worst = result.gaps
        .map((gap) => ({ ...gap, span: Number((gap.toSec - gap.fromSec).toFixed(2)) }))
        .sort((a, b) => b.span - a.span)
        .slice(0, 5);
    console.log(`GAPS ${label} histogram ${JSON.stringify(hist)} largest ${sizes.slice(-5).reverse().join(',')}`);
    console.log(`WORST ${label} ` + worst.map((g) => `${g.words}w@${g.fromSec}s span=${g.span}s`).join(' | '));

    const touched = sentences.filter((s) => result.gaps.some((g) => g.fromWord + g.words - 1 >= s.from && g.fromWord <= s.to));
    const moved = sentences.filter((s) => result.gaps.some((g) => g.fromWord + g.words - 1 >= s.from && g.fromWord <= s.to && g.toSec - g.fromSec > 0.5));

    const variants = [
        alignVariant(SCRIPT.words, deduped, TOTAL, { tolerance: 'strict', adopt: false }),
        alignVariant(SCRIPT.words, deduped, TOTAL, { tolerance: 'strict', adopt: true }),
        alignVariant(SCRIPT.words, deduped, TOTAL, { tolerance: 'loose4', adopt: false }),
        alignVariant(SCRIPT.words, deduped, TOTAL, { tolerance: 'loose4', adopt: true }),
    ];
    for (const v of variants) {
        console.log(`VARIANT ${label} tolerance=${v.tolerance} adopt=${v.adopt} coverage=${(v.coverage * 100).toFixed(2)}% adopted=${v.adopted} gaps=${v.gaps} maxGap=${v.maxGapSec}s inGapsOverHalf=${v.wordsInGapsOverHalfSecond}`);
    }

    return {
        label,
        words: deduped.length,
        failed,
        retried,
        decodeMs,
        wallMs,
        rtf: Number((decodeMs / (TOTAL * 1000)).toFixed(4)),
        rtfWall: Number((wallMs / (TOTAL * 1000)).toFixed(4)),
        coverage: result.coverage,
        gaps: { count: result.gaps.length, histogram: hist, largest: sizes.slice(-5).reverse(), worst },
        sentences: { total: sentences.length, withGap: touched.length, gapOverHalfSecond: moved.length },
        variants,
        transcript: deduped.map((w) => ({ t: w.text.trim(), s: Number(w.startSec.toFixed(2)), e: Number(w.endSec.toFixed(2)) })),
    };
};

/** Prove at runtime whether a text prompt reaches the decoder. Baseline arm only. */
const probePrompt = async () => {
    const fromSec = 140;
    const durSec = 30;
    const text = scriptPrompt(fromSec, durSec);
    let promptIds = null;
    let tokenizeError = null;
    try {
        const encoded = asr.tokenizer(text, { add_special_tokens: false });
        const ids = encoded.input_ids;
        const flat = Array.from(ids.data ?? ids, (v) => Number(v));
        promptIds = flat.slice(0, 200);
    } catch (error) {
        tokenizeError = String(error?.message ?? error);
    }
    const modes = [['none', {}], ['prompt', { prompt: text }], ['prompt_ids', promptIds ? { prompt_ids: promptIds } : {}]];
    const decoded = [];
    for (const [label, extra] of modes) {
        const attempt = await decode(fromSec, durSec, extra);
        decoded.push({ label, optionKeys: Object.keys(extra), text: attempt.text, words: attempt.words.length });
    }
    const base = decoded[0].text;
    const changed = decoded.filter((mode) => mode.text !== base).map((mode) => mode.label);
    const probe = {
        packageVersion: PACKAGE,
        window: { fromSec, durSec },
        promptIdCount: promptIds ? promptIds.length : 0,
        tokenizeError,
        modes: decoded.map((mode) => ({ ...mode, identicalToNoPrompt: mode.text === base })),
        verdict: changed.length === 0
            ? 'no option changed the decode: nothing reaches the decoder in this version, so a prompted pass measures nothing'
            : `these options changed the decode: ${changed.join(', ')}`,
        optionsReadByPackage: ['language', 'task', 'return_timestamps', 'chunk_length_s', 'stride_length_s', 'force_full_sequences'],
        optionsDeclaredButUnread: ['prompt_ids'],
        optionsSetButIgnored: ['prompt', 'condition_on_previous_text', 'no_speech_threshold', 'logprob_threshold'],
    };
    console.log(`PROBE ${probe.verdict} identical=${probe.modes.map((m) => `${m.label}:${m.identicalToNoPrompt}`).join(',')}`);
    return probe;
};

const passes = [];
const payload = () => ({
    arm: ARM,
    model: MODEL,
    packageVersion: PACKAGE,
    window: { win: WIN, overlap: OVERLAP, step: STEP, retryOffsets: RETRY_OFFSETS },
    fixture: WAV,
    durationSec: TOTAL,
    scriptWords: SCRIPT.words.length,
    loadMs,
    passes,
});
const write = () => {
    mkdirSync(dirname(OUT), { recursive: true });
    writeFileSync(OUT, JSON.stringify(payload(), null, 1));
    console.log(`WROTE ${OUT}`);
};

try {
    if (!SKIP_PROBE) {
        const probe = await probePrompt();
        writeFileSync(OUT.replace(/\.json$/, '') + '-probe.json', JSON.stringify(probe, null, 1));
    }
    passes.push(await runPass(ARM));
} finally {
    write();
}
console.log('DONE', JSON.stringify(passes.map((p) => ({ arm: p.label, coverage: (p.coverage * 100).toFixed(2), rtf: p.rtf }))));
