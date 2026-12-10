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
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { alignScriptToTranscript, type ScriptAlignment, type TranscriptWord } from './script-align';
import { ALIGNMENT_MODELS, transcribeForAlignment, type AlignmentModelId } from './transcribe';

/** The window and overlap the measured arms used. Changing either invalidates the numbers. */
export const WINDOW_SEC = 30;
export const OVERLAP_SEC = 2;

/** A 16 kHz mono PCM WAV, read into the samples whisper wants. */
export const readWavSamples = (path: string): Float32Array => {
    const buffer = readFileSync(path);
    const headerBytes = 44;
    const samples = new Int16Array(buffer.buffer, buffer.byteOffset + headerBytes, Math.floor((buffer.length - headerBytes) / 2));
    return Float32Array.from(samples, (value) => value / 32768);
};

/** Whether the model is already on disk, which is what decides a cache hit from a miss. */
export const modelIsCached = (cacheDir: string, modelId: AlignmentModelId): boolean =>
    existsSync(join(cacheDir, ALIGNMENT_MODELS[modelId]));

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
}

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
    durationSec: number;
    cacheDir: string;
    model?: AlignmentModelId;
    budgetMs: number;
}): Promise<AlignmentJobResult> => {
    const started = Date.now();
    const requested = options.model ?? 'medium';
    const cache = modelIsCached(options.cacheDir, requested) ? 'hit' : 'miss';
    const samples = readWavSamples(options.audioPath);
    const rate = 16000;
    const ratePerSec = options.scriptWords.length / options.durationSec;

    let loadMs = 0;
    let decodeMs = 0;
    let windows = 0;
    let failedWindows = 0;

    const transcribe = async (request: { modelId: AlignmentModelId; model: string }): Promise<TranscriptWord[]> => {
        // A runtime import of a package the render path installs but the unit tests do not: the name
        // is held in a variable so the type checker does not resolve it at build time.
        const transformers = '@huggingface/transformers';
        const { env, pipeline } = (await import(transformers)) as unknown as {
            env: { cacheDir: string };
            pipeline: (task: string, model: string, options?: Record<string, unknown>) => Promise<unknown>;
        };
        env.cacheDir = options.cacheDir;
        const loadStart = Date.now();
        // q8 is the dtype the accuracy and cost numbers were measured with: the same weights, a
        // quarter of the memory, and the only reason medium fits a runner at all.
        const asr = (await pipeline('automatic-speech-recognition', request.model, { dtype: 'q8' })) as (
            audio: Float32Array,
            options: Record<string, unknown>
        ) => Promise<DecodeOutput>;
        loadMs += Date.now() - loadStart;

        const decodeWindow = async (fromSec: number, durSec: number) => {
            const a = Math.max(0, Math.floor(fromSec * rate));
            const b = Math.min(samples.length, Math.floor((fromSec + durSec) * rate));
            const at = Date.now();
            const out = await asr(samples.subarray(a, b), {
                return_timestamps: 'word',
                chunk_length_s: 30,
                stride_length_s: 0,
                language: 'ar',
                task: 'transcribe',
            });
            decodeMs += Date.now() - at;
            return (out.chunks ?? []).map((chunk) => ({
                text: String(chunk.text),
                startSec: fromSec + chunk.timestamp[0],
                endSec: fromSec + (chunk.timestamp[1] ?? chunk.timestamp[0]),
            }));
        };

        const kept: TranscriptWord[] = [];
        const step = WINDOW_SEC - OVERLAP_SEC;
        for (let start = 0; start < options.durationSec; start += step) {
            const dur = Math.min(WINDOW_SEC, options.durationSec - start);
            windows += 1;
            const heard = await decodeWindow(start, dur);
            // A window whose word count is nowhere near the script's own rate is a decode failure,
            // not a fast speaker: it is counted and dropped rather than aligned against.
            const expected = ratePerSec * dur;
            if (heard.length < expected * 0.35 || heard.length > expected * 2.2) {
                failedWindows += 1;
                continue;
            }
            kept.push(...heard);
        }
        kept.sort((a, b) => a.startSec - b.startSec);
        // The overlap duplicates the words that straddle a window edge.
        return kept.filter((word, index) => {
            const previous = kept[index - 1];
            return !(previous && previous.text.trim() === word.text.trim() && Math.abs(word.startSec - previous.startSec) < 0.4);
        });
    };

    const transcription = await transcribeForAlignment({
        audioPath: options.audioPath,
        transcribe: transcribe as never,
        model: options.model,
        budgetMs: options.budgetMs,
    });
    const alignment = alignScriptToTranscript(options.scriptWords, transcription.words, options.durationSec);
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
    };
};
