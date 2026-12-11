/**
 * The alignment job: transcribe a narration, then place the script's words on the times it heard.
 *
 * This is its own job rather than a phase inside a chunk draw, because the model is the expensive
 * part and the chunk loop is the wrong place to pay for it. Measured on the 346s Egyptian-Arabic
 * fixture: whisper-medium decodes in 361s against whisper-small's 188s, so the work is queued once
 * per render, before any chunk is drawn, with its own budget and its own model cache.
 *
 * The decode is windowed at 30s with a 2s overlap, exactly the arm the accuracy numbers were
 * measured on: 96.68% coverage with gap adoption on medium, 91.14% on small. More overlap measured
 * worse and is not offered here.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { alignScriptToTranscript, type ScriptAlignment, type TranscriptWord } from './script-align';
import { ALIGN_MEMORY_CEILING_MB } from './alignment-cost';
import {
    ALIGNMENT_MODELS,
    TranscriptionUnavailable,
    transcribeForAlignment,
    type AlignmentModelId,
    type TranscriptionAttempt,
    type TranscriptionCounters,
    type TranscriptionOutcome,
} from './transcribe';

/** The window and overlap the measured arms used. Changing either invalidates the numbers. */
export const WINDOW_SEC = 30;
export const OVERLAP_SEC = 2;

/** What whisper takes, and the only rate this job will hand it. */
export const TARGET_RATE = 16000;

function wavFail(message: string): never {
    throw new Error(`WAV: ${message}`);
}

export interface WavAudio {
    /** The file's own samples at its own rate, as floats in [-1, 1]. */
    samples: Float32Array;
    sampleRate: number;
    channels: number;
    bitsPerSample: number;
    /** Length of the audio the file actually holds, which is the clock every window is cut on. */
    durationSec: number;
}

/**
 * Reads a PCM WAV by walking its chunks. The header is not assumed: production narration arrives at
 * 22050, 24000 or 44100 Hz as often as at 16 kHz, and skipping a fixed 44 bytes read every one of
 * those as if it were 16 kHz, which made whisper hear the file slowed down and put every word late.
 */
export const readWav = (path: string): WavAudio => {
    const buffer = readFileSync(path);
    if (buffer.length < 12 || buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
        wavFail('not a RIFF/WAVE file');
    }
    let format: { audioFormat: number; channels: number; sampleRate: number; bitsPerSample: number } | null = null;
    let data: { offset: number; size: number } | null = null;
    for (let at = 12; at + 8 <= buffer.length; ) {
        const id = buffer.toString('ascii', at, at + 4);
        const size = buffer.readUInt32LE(at + 4);
        const body = at + 8;
        if (id === 'fmt ') {
            format = {
                audioFormat: buffer.readUInt16LE(body),
                channels: buffer.readUInt16LE(body + 2),
                sampleRate: buffer.readUInt32LE(body + 4),
                bitsPerSample: buffer.readUInt16LE(body + 14),
            };
        } else if (id === 'data') {
            data = { offset: body, size: Math.min(size, buffer.length - body) };
            break;
        }
        at = body + size + (size % 2);
    }
    if (!format) throw new Error('WAV: no fmt chunk');
    if (!data) throw new Error('WAV: no data chunk');
    // 1 is plain PCM and 0xFFFE is WAVE_FORMAT_EXTENSIBLE, which ffmpeg writes for the same samples.
    if (format.audioFormat !== 1 && format.audioFormat !== 0xfffe) wavFail(`compressed audio (format ${format.audioFormat}) is not supported`);
    if (format.bitsPerSample !== 16) wavFail(`expected 16-bit samples, found ${format.bitsPerSample}`);
    if (format.sampleRate <= 0) wavFail('sample rate is zero');
    const count = Math.floor(data.size / 2);
    const samples = new Float32Array(count);
    for (let i = 0; i < count; i += 1) samples[i] = buffer.readInt16LE(data.offset + i * 2) / 32768;
    return {
        samples,
        sampleRate: format.sampleRate,
        channels: format.channels,
        bitsPerSample: format.bitsPerSample,
        durationSec: count / format.channels / format.sampleRate,
    };
};

/**
 * The anti-alias filter a decimation needs, as a Blackman-windowed sinc.
 *
 * A box average was the first attempt and it was not good enough: its width is the decimation ratio,
 * so at 24 kHz in it was 1.5 input samples wide, which nulls at 16 kHz rather than at the 8 kHz the
 * 16 kHz target can carry. Measured on the old filter, a 10 kHz tone came out at 0.433 of its
 * amplitude, so 87% of a frequency the target cannot represent folded back into the speech band at
 * 6 kHz. Sibilance folded into the band is noise added immediately before a model that already
 * mishears words, so the cutoff is set at 7 kHz with a window that reaches deep attenuation by 9 kHz.
 */
export const lowPassTaps = (cutoffHz: number, sampleRate: number, taps: number): Float32Array => {
    const middle = (taps - 1) / 2;
    const cutoff = cutoffHz / sampleRate;
    const h = new Float32Array(taps);
    let sum = 0;
    for (let n = 0; n < taps; n += 1) {
        const k = n - middle;
        const sinc = k === 0 ? 2 * cutoff : Math.sin(2 * Math.PI * cutoff * k) / (Math.PI * k);
        const window =
            0.42 - 0.5 * Math.cos((2 * Math.PI * n) / (taps - 1)) + 0.08 * Math.cos((4 * Math.PI * n) / (taps - 1));
        h[n] = sinc * window;
        sum += h[n];
    }
    // Unity gain at DC: the filter must not change how loud the narration is.
    for (let n = 0; n < taps; n += 1) h[n] /= sum;
    return h;
};

/** Where the anti-alias filter stops passing: below the 8 kHz the 16 kHz target can carry. */
export const RESAMPLE_CUTOFF_HZ = 7000;

/**
 * Brings a mono file to 16 kHz. The filter is applied at the input rate and the output is taken at
 * every `ratio`-th position, which is a decimation rather than an interpolation of a downsampled
 * signal. Upward resampling is refused, because narration below 16 kHz is not a case this path has
 * measured and inventing samples is worse than failing.
 */
export const resampleTo16k = (samples: Float32Array, sampleRate: number): Float32Array => {
    if (sampleRate === TARGET_RATE) return samples;
    if (sampleRate < TARGET_RATE) wavFail(`${sampleRate} Hz is below the 16 kHz this job needs`);
    const ratio = sampleRate / TARGET_RATE;
    // Enough taps that the transition band fits between the 7 kHz cutoff and the 8 kHz the target
    // can carry: a Blackman window needs roughly 5.5 cycles of transition per tap.
    const taps = 2 * Math.round(5.5 * (sampleRate / (TARGET_RATE / 2 - RESAMPLE_CUTOFF_HZ)) / 2) + 1;
    const h = lowPassTaps(RESAMPLE_CUTOFF_HZ, sampleRate, taps);
    const middle = (taps - 1) / 2;
    const outLength = Math.floor(samples.length / ratio);
    const out = new Float32Array(outLength);
    for (let i = 0; i < outLength; i += 1) {
        const centre = Math.round(i * ratio);
        let acc = 0;
        for (let k = 0; k < taps; k += 1) {
            const j = centre - middle + k;
            if (j >= 0 && j < samples.length) acc += samples[j] * h[k];
        }
        out[i] = acc;
    }
    return out;
};

/**
 * The narration as whisper wants it: mono, 16 kHz, and its true length.
 *
 * Stereo is refused on purpose, not by oversight: this path is fed by `pcmToWav`, which writes mono,
 * and a downmix here would silently pick a rule for channels this job has never been given. A named
 * error sends the caller to the encoder that knows what the two channels are.
 */
export const readWavSamples = (path: string): { samples: Float32Array; durationSec: number } => {
    const wav = readWav(path);
    if (wav.channels !== 1) wavFail(`expected mono narration, found ${wav.channels} channels`);
    return { samples: resampleTo16k(wav.samples, wav.sampleRate), durationSec: wav.durationSec };
};

/**
 * Whether the model's weights are already on disk, which is what decides a cache hit from a miss.
 *
 * Not the directory: a download that was interrupted leaves the directory behind with half its
 * files, and reporting that as a hit promises a saving that will not happen. The weights are the
 * thing the run cannot proceed without, so they are the thing that is checked.
 */
export const modelIsCached = (cacheDir: string, modelId: AlignmentModelId): boolean => {
    const dir = join(cacheDir, ALIGNMENT_MODELS[modelId]);
    if (!existsSync(dir)) return false;
    const pending = [dir];
    while (pending.length > 0) {
        const current = pending.pop() as string;
        let entries;
        try {
            entries = readdirSync(current, { withFileTypes: true });
        } catch {
            return false;
        }
        for (const entry of entries) {
            if (entry.isDirectory()) {
                pending.push(join(current, entry.name));
            } else if (entry.name.endsWith('.onnx')) {
                return true;
            }
        }
    }
    return false;
};

export interface AlignmentJobResult {
    alignment: ScriptAlignment;
    model: AlignmentModelId;
    requested?: AlignmentModelId;
    fallbackReason?: string;
    cache: 'hit' | 'miss';
    loadMs: number;
    decodeMs: number;
    wallMs: number;
    peakRssMb: number;
    windows: number;
    failedWindows: number;
    /** One entry per model attempt, so a fallback run shows what each attempt cost. */
    attempts: TranscriptionAttempt[];
}

/**
 * What the ad records about its own alignment: the model that actually drew the word timings, and
 * the reason when that is not the one asked for. One value so a job cannot record the model
 * without the reason, or the reason without the model it explains.
 */
export interface AlignmentProvenance {
    alignmentModel: AlignmentModelId;
    /**
     * Why the model that drew the times is not the one asked for. Absent when it is: a job that
     * asked for nothing and got the default has nothing to explain, and a label saying so reads on
     * screen as a degradation that did not happen.
     */
    alignmentModelReason?: string;
}

export const alignmentProvenance = (
    result: Pick<AlignmentJobResult, 'model' | 'requested' | 'fallbackReason'>
): AlignmentProvenance => ({
    alignmentModel: result.model,
    ...(result.fallbackReason ?? (result.requested ? `requested ${result.requested}` : undefined)
        ? { alignmentModelReason: (result.fallbackReason ?? `requested ${result.requested}`) as string }
        : {}),
});

/**
 * The window loop, with its clock handed in.
 *
 * The clock is a parameter rather than `Date.now()` inside, so a test can drive an attempt past its
 * deadline without waiting ten minutes for a real decode: the reviewer removed the deadline check
 * and the suite did not notice, which is exactly what an untestable clock buys.
 *
 * Counters travel on the error as well as in the result. The row that exists to show a medium attempt
 * that decoded most of a file and then lost its budget is worthless if it reports zeros.
 */
export interface AlignmentProgress {
    /** Windows decoded so far, and how many there are in total. */
    done: number;
    windows: number;
    /** Milliseconds since this attempt started decoding, so an estimate can be checked against it. */
    elapsedMs: number;
    /** The narration's length: a caller turns the rate and this into a remaining time. */
    audioSec: number;
    failedWindows: number;
}

export const decodeWindows = async (options: {
    durationSec: number;
    ratePerSec: number;
    deadlineAt: number;
    counters: TranscriptionCounters;
    now?: () => number;
    decodeWindow: (fromSec: number, durSec: number) => Promise<TranscriptWord[]>;
    /** Called after every window: this is what makes a progress bar follow the work, not a model of it. */
    onWindow?: (progress: AlignmentProgress) => void;
}): Promise<{ words: TranscriptWord[]; counters: TranscriptionCounters }> => {
    const now = options.now ?? Date.now;
    const counters = options.counters;
    const kept: TranscriptWord[] = [];
    const step = WINDOW_SEC - OVERLAP_SEC;
    const total = Math.max(1, Math.ceil(options.durationSec / step));
    const startedAt = now();
    for (let start = 0; start < options.durationSec; start += step) {
        // The budget is checked here, between windows, because this is the only point where the
        // decode can stop cleanly: an abandoned attempt stops within one window instead of decoding
        // on beside the model that replaced it and doubling the memory it was meant to save.
        if (now() > options.deadlineAt) {
            const error = new TranscriptionUnavailable('budget', 'transcription stopped at its budget');
            (error as TranscriptionUnavailable & { counters?: TranscriptionCounters }).counters = { ...counters };
            throw error;
        }
        const dur = Math.min(WINDOW_SEC, options.durationSec - start);
        counters.windows += 1;
        const at = now();
        const heard = await options.decodeWindow(start, dur);
        counters.decodeMs += now() - at;
        // A window whose word count is nowhere near the script's own rate is a decode failure, not a
        // fast speaker: it is counted and dropped rather than aligned against.
        const expected = options.ratePerSec * dur;
        const failed = heard.length < expected * 0.35 || heard.length > expected * 2.2;
        if (failed) counters.failedWindows += 1;
        options.onWindow?.({
            done: counters.windows,
            windows: total,
            elapsedMs: now() - startedAt,
            audioSec: options.durationSec,
            failedWindows: counters.failedWindows,
        });
        // A decode that grows past the ceiling stops here, by name. The runner's OOM killer would
        // take the whole job instead, and a job that disappears reads to the person as a render that
        // never happened rather than a measurement that could not finish.
        const rssMb = process.memoryUsage().rss / (1024 * 1024);
        if (rssMb > ALIGN_MEMORY_CEILING_MB) {
            const error = new TranscriptionUnavailable(
                'memory',
                `the decode reached ${Math.round(rssMb)} MB at window ${counters.windows}, past the ${ALIGN_MEMORY_CEILING_MB} MB ceiling`
            );
            (error as TranscriptionUnavailable & { counters?: TranscriptionCounters }).counters = { ...counters };
            throw error;
        }
        if (failed) continue;
        kept.push(...heard);
    }
    kept.sort((a, b) => a.startSec - b.startSec);
    // The overlap duplicates the words that straddle a window edge.
    const words = kept.filter((word, index) => {
        const previous = kept[index - 1];
        return !(previous && previous.text.trim() === word.text.trim() && Math.abs(word.startSec - previous.startSec) < 0.4);
    });
    return { words, counters };
};

interface DecodeOutput {
    chunks?: Array<{ text: string; timestamp: [number, number | null] }>;
}

/**
 * Runs the job. The model is loaded through the transformers package on demand, so this module can
 * be imported (and its pure parts tested) where that package is not installed.
 */
export const runAlignmentJob = async (options: {
    audioPath: string;
    scriptWords: ReadonlyArray<string>;
    cacheDir: string;
    model?: AlignmentModelId;
    budgetMs: number;
    /** One call per decoded window, so a caller can show the work rather than a guess at it. */
    onProgress?: (progress: AlignmentProgress) => void;
}): Promise<AlignmentJobResult> => {
    const started = Date.now();
    const requested = options.model ?? 'medium';
    const cache = modelIsCached(options.cacheDir, requested) ? 'hit' : 'miss';
    // The file's own length is the clock: a caller's duration is a claim, the sample count is not.
    const { samples, durationSec } = readWavSamples(options.audioPath);
    const rate = TARGET_RATE;
    const ratePerSec = options.scriptWords.length / durationSec;

    const transcribe = async (request: {
        modelId: AlignmentModelId;
        model: string;
        deadlineAt: number;
    }): Promise<TranscriptionOutcome> => {
        // A runtime import of a package the render path installs but the unit tests do not: the name
        // is held in a variable so the type checker does not resolve it at build time.
        const transformers = '@huggingface/transformers';
        const { env, pipeline } = (await import(transformers)) as unknown as {
            env: { cacheDir: string };
            pipeline: (task: string, model: string, options?: Record<string, unknown>) => Promise<unknown>;
        };
        env.cacheDir = options.cacheDir;
        // Counters belong to this attempt alone. A fallback run used to report the sum of both
        // decodes against the model that finished, which hid exactly the case worth looking at.
        const counters: TranscriptionCounters = { loadMs: 0, decodeMs: 0, windows: 0, failedWindows: 0 };
        const loadStart = Date.now();
        // q8 is the dtype the accuracy and cost numbers were measured with: the same weights, a
        // quarter of the memory, and the only reason medium fits a runner at all.
        const asr = (await pipeline('automatic-speech-recognition', request.model, { dtype: 'q8' })) as (
            audio: Float32Array,
            options: Record<string, unknown>
        ) => Promise<DecodeOutput>;
        counters.loadMs = Date.now() - loadStart;

        const decodeWindow = async (fromSec: number, durSec: number) => {
            const a = Math.max(0, Math.floor(fromSec * rate));
            const b = Math.min(samples.length, Math.floor((fromSec + durSec) * rate));
            const out = await asr(samples.subarray(a, b), {
                return_timestamps: 'word',
                chunk_length_s: 30,
                stride_length_s: 0,
                language: 'ar',
                task: 'transcribe',
            });
            return (out.chunks ?? []).map((chunk) => ({
                text: String(chunk.text),
                startSec: fromSec + chunk.timestamp[0],
                endSec: fromSec + (chunk.timestamp[1] ?? chunk.timestamp[0]),
            }));
        };

        return decodeWindows({
            durationSec,
            ratePerSec,
            deadlineAt: request.deadlineAt,
            counters,
            decodeWindow,
            onWindow: options.onProgress,
        });
    };

    const transcription = await transcribeForAlignment({
        audioPath: options.audioPath,
        transcribe,
        model: options.model,
        budgetMs: options.budgetMs,
    });
    // Totals across attempts, for the one-line summary; the split lives in `attempts`.
    const loadMs = transcription.attempts.reduce((sum, attempt) => sum + attempt.loadMs, 0);
    const decodeMs = transcription.attempts.reduce((sum, attempt) => sum + attempt.decodeMs, 0);
    const windows = transcription.attempts.reduce((sum, attempt) => sum + attempt.windows, 0);
    const failedWindows = transcription.attempts.reduce((sum, attempt) => sum + attempt.failedWindows, 0);
    const alignment = alignScriptToTranscript(options.scriptWords, transcription.words, durationSec);
    return {
        alignment,
        model: transcription.model,
        ...(transcription.requested ? { requested: transcription.requested } : {}),
        ...(transcription.fallbackReason ? { fallbackReason: transcription.fallbackReason } : {}),
        cache,
        loadMs,
        decodeMs,
        wallMs: Date.now() - started,
        peakRssMb: Math.round(process.resourceUsage().maxRSS / 1024),
        windows,
        failedWindows,
        attempts: transcription.attempts,
    };
};
