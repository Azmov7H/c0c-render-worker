/**
 * Which model transcribes the narration for alignment, and what happens when the big one will not
 * run.
 *
 * Measured on the 346s Egyptian-Arabic fixture (asr-eval, run 48610093106): whisper-medium at a 2s
 * window overlap reaches 96.68% coverage with gap adoption and a 1.56s worst hole, against
 * whisper-small's 83.39% and 3.96s. Accuracy over speed is the standing call, so medium is the
 * default. It is also the model that can fail on a small box, so the fallback is not decoration:
 * a render must complete on the smaller model rather than fail because the larger one would not
 * load, run out of memory, or take longer than the step is allowed.
 *
 * The chosen model travels back with the words, so the advertisement can record which model placed
 * its words, the same way it records which builder drew the video.
 */
import type { TranscriptWord } from './script-align';

export type AlignmentModelId = 'medium' | 'small';

/** The model ids the evaluator measured, not guesses: these are what the numbers belong to. */
export const ALIGNMENT_MODELS: Readonly<Record<AlignmentModelId, string>> = {
    medium: 'Xenova/whisper-medium',
    small: 'Xenova/whisper-small',
};

export const DEFAULT_ALIGNMENT_MODEL: AlignmentModelId = 'medium';

/** Why a model could not be used. Only these four are real production failures. */
export type TranscriptionFailure = 'load' | 'memory' | 'budget' | 'silent';

export interface TranscriptionRequest {
    audioPath: string;
    modelId: AlignmentModelId;
    /** The model's own id, for a loader that needs the string rather than the name. */
    model: string;
    budgetMs: number;
    /**
     * When this attempt must stop, as a wall-clock instant. The decode checks it between windows so
     * an abandoned attempt actually stops instead of decoding alongside the model that replaced it.
     */
    deadlineAt: number;
}

/** What one attempt cost. Per attempt, so a fallback run reports what each model did, not a sum. */
export interface TranscriptionCounters {
    loadMs: number;
    decodeMs: number;
    windows: number;
    failedWindows: number;
}

export interface TranscriptionOutcome {
    words: TranscriptWord[];
    counters?: TranscriptionCounters;
}

/** One attempt, with the model that made it and, when it failed, what kind of failure it was. */
export interface TranscriptionAttempt extends TranscriptionCounters {
    model: AlignmentModelId;
    failure?: TranscriptionFailure;
}

/** Loads a model and decodes the file. Injectable so a test can fail it without a download. */
export type Transcriber = (request: TranscriptionRequest) => Promise<TranscriptionOutcome>;

export interface TranscriptionResult {
    words: TranscriptWord[];
    /** The model that actually produced the words. This is what the advertisement records. */
    model: AlignmentModelId;
    /** The model that was asked for, when it differs from the one that ran. */
    requested?: AlignmentModelId;
    /** Why the requested model was not used, in words a panel can show. */
    fallbackReason?: string;
    /** Every attempt in order, so the panel can show a fallback run as two attempts, not one blob. */
    attempts: TranscriptionAttempt[];
}

/** A model that could not be used, classified by what actually fails in production. */
export class TranscriptionUnavailable extends Error {
    readonly code = 'ALIGNMENT_TRANSCRIPTION_UNAVAILABLE';

    constructor(
        readonly failure: TranscriptionFailure,
        message: string
    ) {
        super(message);
        this.name = 'TranscriptionUnavailable';
    }
}

const MESSAGES: Readonly<Record<TranscriptionFailure, string>> = {
    load: 'the model could not be downloaded or loaded',
    memory: 'the model ran out of memory',
    budget: 'the model took longer than its step allows',
    silent: 'the narration produced no words it could use',
};

/**
 * What kind of failure this is. An out-of-memory kill does not arrive as a tidy error: it is an
 * allocation failure, a killed worker, or the runtime's own message, so all three are read here.
 * Anything unrecognised is treated as a load failure, because the response is the same: use the
 * smaller model rather than fail the render.
 */
export const classifyTranscriptionFailure = (error: unknown): TranscriptionFailure => {
    if (error instanceof TranscriptionUnavailable) return error.failure;
    const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    if (/out of memory|oom|allocation failed|heap|bad_alloc/i.test(text)) return 'memory';
    if (/budget|timeout|timed out|deadline|exceeded/i.test(text)) return 'budget';
    return 'load';
};

const withBudget = async <T>(work: Promise<T>, budgetMs: number, label: string): Promise<T> => {
    let timer: NodeJS.Timeout | undefined;
    const budget = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new TranscriptionUnavailable('budget', `${label} ${MESSAGES.budget}`)), budgetMs);
        timer.unref?.();
    });
    try {
        return await Promise.race([work, budget]);
    } finally {
        if (timer) clearTimeout(timer);
        // A decode that finishes after its budget must not become an unhandled rejection.
        void Promise.resolve(work).catch(() => undefined);
    }
};

/**
 * Transcribe with the requested model, falling back to the small one when it cannot be used.
 *
 * The fallback fires on the three things that actually fail: the model will not download or load,
 * it runs out of memory, or the decode runs past its budget. A render completes on the smaller
 * model instead of failing, and the reason travels with the result so the ad can say why.
 */
export const transcribeForAlignment = async (options: {
    audioPath: string;
    transcribe: Transcriber;
    model?: AlignmentModelId;
    budgetMs: number;
}): Promise<TranscriptionResult> => {
    const requested = options.model ?? DEFAULT_ALIGNMENT_MODEL;
    const attempts: TranscriptionAttempt[] = [];
    const run = async (modelId: AlignmentModelId): Promise<TranscriptionOutcome> => {
        const started = Date.now();
        const record = (failure?: TranscriptionFailure, fromError?: TranscriptionCounters): void => {
            // An abandoned attempt throws with the counters it had reached, so its row says what it
            // actually spent instead of four zeros.
            const counters = fromError ?? outcome?.counters;
            attempts.push({
                model: modelId,
                loadMs: counters?.loadMs ?? 0,
                decodeMs: counters?.decodeMs ?? 0,
                windows: counters?.windows ?? 0,
                failedWindows: counters?.failedWindows ?? 0,
                ...(failure ? { failure } : {}),
            });
        };
        let outcome: TranscriptionOutcome | undefined;
        try {
            outcome = await withBudget(
                options.transcribe({
                    audioPath: options.audioPath,
                    modelId,
                    model: ALIGNMENT_MODELS[modelId],
                    budgetMs: options.budgetMs,
                    deadlineAt: started + options.budgetMs,
                }),
                options.budgetMs,
                `${modelId} transcription`
            );
        } catch (error) {
            record(classifyTranscriptionFailure(error), (error as { counters?: TranscriptionCounters }).counters);
            throw error;
        }
        // Nothing heard is a failure, not a success with a zero on it: an empty decode would
        // otherwise be aligned into a fully interpolated timeline that looks like a finished render.
        if (outcome.words.length === 0) {
            const silent = new TranscriptionUnavailable('silent', `${modelId} heard no words`);
            record('silent');
            throw silent;
        }
        record();
        return outcome;
    };

    try {
        const outcome = await run(requested);
        return { words: outcome.words, model: requested, attempts };
    } catch (error) {
        const failure = classifyTranscriptionFailure(error);
        const reason = `${requested}: ${MESSAGES[failure]}`;
        if (requested === 'small') {
            throw new TranscriptionUnavailable(failure, `Alignment transcription failed (${reason})`);
        }
        try {
            const outcome = await run('small');
            return { words: outcome.words, model: 'small', requested, fallbackReason: reason, attempts };
        } catch (fallbackError) {
            const fallbackFailure = classifyTranscriptionFailure(fallbackError);
            throw new TranscriptionUnavailable(
                fallbackFailure,
                `Alignment transcription failed (${reason}; small: ${MESSAGES[fallbackFailure]})`
            );
        }
    }
};
