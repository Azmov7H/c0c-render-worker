/**
 * Measure how well a transcriber can place the script on a real narration.
 *
 * Runs on the runner, not on a laptop: whisper-small needs more memory than a small box has, and
 * the point of the run is to answer two questions with numbers, not with an estimate:
 *   1. what coverage does whisper-small reach on a six minute Egyptian Arabic narration, with and
 *      without an initial prompt carrying the script text;
 *   2. how long the whole file takes to transcribe on this machine.
 *
 * Audio is decoded in fixed 30 second windows with a 2 second overlap, each window decoded on its
 * own so no decoder state carries across the file. Every window is validated against the script's
 * own word rate before it is accepted, and a window that fails is retried at shifted offsets before
 * being reported as a gap.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { pipeline } from '@huggingface/transformers';
import { alignScriptToTranscript } from '../dist/modules/audio/script-align.js';

const WAV = 'fixtures/asr/narration16k.wav';
const SCRIPT = JSON.parse(readFileSync('fixtures/asr/script.json', 'utf8'));
const TOTAL = SCRIPT.durationSec;
const RATE = SCRIPT.words.length / TOTAL;
const WIN = 30, OVERLAP = 2, STEP = WIN - OVERLAP;
const MODEL = process.env.ASR_MODEL ?? 'Xenova/whisper-small';

// The WAV is committed at the model's own rate, so nothing here needs ffmpeg: the runner image
// does not carry it, and a decode step is not worth a dependency for one fixture.
const buf = readFileSync(WAV);
const pcm = new Int16Array(buf.buffer, buf.byteOffset + 44, (buf.length - 44) / 2);
const rate = 16000;

const startedAt = Date.now();
const asr = await pipeline('automatic-speech-recognition', MODEL, { dtype: 'q8' });
console.log(`MODEL ${MODEL} loaded in ${Date.now() - startedAt}ms`);

/** The script text that belongs to a window, so the prompt stays local to what is being said. */
const scriptPrompt = (from, dur) => {
    const first = Math.floor(from * RATE);
    const count = Math.ceil(dur * RATE);
    return SCRIPT.words.slice(Math.max(0, first - 2), first + count + 2).join(' ');
};

const decode = async (from, dur, prompt) => {
    const a = Math.max(0, Math.floor(from * rate));
    const b = Math.min(pcm.length, Math.floor((from + dur) * rate));
    const audio = Float32Array.from(pcm.subarray(a, b), (v) => v / 32768);
    const t0 = Date.now();
    const options = {
        language: 'ar',
        task: 'transcribe',
        return_timestamps: 'word',
        chunk_length_s: 30,
        stride_length_s: 0,
        no_speech_threshold: 0.6,
        logprob_threshold: -1.0,
        condition_on_previous_text: false,
    };
    if (prompt) options.prompt = prompt;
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

const runPass = async (label, usePrompt) => {
    const kept = [];
    const failed = [];
    let decodeMs = 0;
    const t0 = Date.now();
    for (let start = 0; start < TOTAL; start += STEP) {
        const dur = Math.min(WIN, TOTAL - start);
        let attempt = await decode(start, dur, usePrompt ? scriptPrompt(start, dur) : null);
        decodeMs += attempt.ms;
        let ok = plausible(attempt.words, dur);
        for (const shift of [4, -4, 8]) {
            if (ok) break;
            const alt = await decode(Math.max(0, start + shift), dur, usePrompt ? scriptPrompt(start, dur) : null);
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
    const result = alignScriptToTranscript(SCRIPT.words, deduped, TOTAL);
    const wallMs = Date.now() - t0;
    console.log(`PASS ${label} words=${deduped.length} failedWindows=${failed.length}@${failed.join(',')} coverage=${(result.coverage * 100).toFixed(1)}% gaps=${result.gaps.length} interpolated=${result.gaps.reduce((s, g) => s + g.words, 0)} decodeMs=${decodeMs} wallMs=${wallMs} rtf=${(decodeMs / (TOTAL * 1000)).toFixed(3)}`);
    // Coverage treats a one word gap and a forty word gap as the same failure. They are not: a word
    // between two placed neighbours is a fraction of a second out, so report the shape of the gaps.
    const sizes = result.gaps.map((gap) => gap.words).sort((a, b) => a - b);
    const hist = {};
    for (const size of sizes) hist[size] = (hist[size] ?? 0) + 1;
    console.log(`GAPS ${label} histogram ${JSON.stringify(hist)} largest ${sizes.slice(-5).reverse().join(',')}`);
    const worst = result.gaps
        .map((gap) => ({ ...gap, span: Number((gap.toSec - gap.fromSec).toFixed(2)) }))
        .sort((a, b) => b.span - a.span)
        .slice(0, 5);
    console.log(`WORST ${label} ` + worst.map((g) => `${g.words}w@${g.fromSec}s span=${g.span}s perWord=${(g.span / g.words).toFixed(2)}s`).join(' | '));
    // Which sentences carry a gap, and which carry one big enough to move the line's boundary.
    const sentenceEnds = [];
    SCRIPT.words.forEach((word, index) => { if (/[.!?؟]$/.test(word)) sentenceEnds.push(index); });
    const sentences = [];
    let start = 0;
    for (const end of sentenceEnds) { sentences.push({ from: start, to: end }); start = end + 1; }
    if (start < SCRIPT.words.length) sentences.push({ from: start, to: SCRIPT.words.length - 1 });
    const touched = sentences.filter((sentence) => result.gaps.some((gap) => gap.fromWord + gap.words - 1 >= sentence.from && gap.fromWord <= sentence.to));
    const moved = sentences.filter((sentence) => result.gaps.some((gap) => gap.fromWord + gap.words - 1 >= sentence.from && gap.fromWord <= sentence.to && gap.toSec - gap.fromSec > 0.5));
    console.log(`SENTENCES ${label} total=${sentences.length} withGap=${touched.length} gapOverHalfSecond=${moved.length}`);
    const find = (needle) => result.words.filter((w) => w.text.includes(needle)).map((w) => `${w.startSec.toFixed(2)}:${w.source[0]}`).join(',');
    if (label.endsWith('prompt')) console.log(`TIMINGS ${JSON.stringify(result.words.map((w) => [w.text, Number(w.startSec.toFixed(3)), Number(w.endSec.toFixed(3)), w.source === 'transcript' ? 1 : 0]))}`);
    console.log(`ANCHORS ${label} شكلها=${find('شكلها')} تقارير=${find('تقارير')} روتيني=${find('روتيني')} واقفين=${find('واقفين')}`);
    // The gap shape goes into the result file too, not only into the log: coverage alone treats a
    // one word gap and a forty word gap as the same failure, and the log is not readable without
    // the run.
    return {
        label,
        coverage: result.coverage,
        failed,
        decodeMs,
        wallMs,
        words: deduped.length,
        interpolatedWords: result.gaps.reduce((sum, gap) => sum + gap.words, 0),
        gaps: {
            count: result.gaps.length,
            histogram: hist,
            largest: sizes.slice(-5).reverse(),
            worst,
        },
        sentences: { total: sentences.length, withGap: touched.length, gapOverHalfSecond: moved.length },
    };
};

// The numbers go into the repository, not into /tmp. A run whose result is only in its own log
// cannot be checked by the next person without paying for the run again, which is how this
// question stayed open while a harness for it already existed.
const OUT = 'fixtures/asr/eval-result.json';
const write = () => {
    writeFileSync(OUT, JSON.stringify({ model: MODEL, fixture: WAV, durationSec: TOTAL, words: SCRIPT.words.length, passes }, null, 1));
    console.log(`WROTE ${OUT}`);
};

const passes = [];
try {
    passes.push(await runPass('small-noprompt', false));
    write();
    passes.push(await runPass('small-prompt', true));
} finally {
    // Written after every pass and again on the way out, so a run that hits the timeout still
    // leaves whatever it did measure instead of nothing at all.
    write();
}
console.log('DONE', JSON.stringify(passes.map((p) => ({ label: p.label, coverage: (p.coverage * 100).toFixed(1) }))));
