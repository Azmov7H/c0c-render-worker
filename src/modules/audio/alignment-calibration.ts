/**
 * The shift a measured alignment needs before it is written down.
 *
 * A speech model's word boundaries sit slightly late against the voice it heard: the model reports
 * where a word landed in its own decode, and a caption that starts there reads behind the mouth.
 *
 * A constant lives here only when somebody measured it the way the design asks: verified against
 * acoustic anchors in the audio rather than against the provider's own timestamps, with the spread
 * recorded beside the median. An entry says when it was measured and how, so a reader can judge it.
 * An unmeasured language gets the model's own times, and the panel says so plainly instead of being
 * moved by a number nobody validated.
 *
 * The Arabic entries below come from fixtures/asr/edge on the asr-eval branch: eight sentence-initial
 * words anchored to the first frame above 6% of peak after the nearest silence in narration16k.wav
 * (a frozen set, so every model is measured against the same eight points), compared with the times
 * the aligner produced for the same script words. Aligned minus onset, in milliseconds.
 *
 * whisper-medium: 150 160 230 250 290 290 390 450 -> median 270, min 150, max 450
 * whisper-small:   70 100 110 150 150 170 210 290 -> median 150, min  70, max 290
 *
 * Two things to keep beside those numbers. The word-for-word comparison against the provider put the
 * medium lateness at a median of 297 ms, so the anchors agree with it to within 27 ms; the anchor
 * number is the one recorded here because it measures the voice instead of another estimate. And the
 * energy gate fires a little after the true onset, which flatters the later estimate, so the real
 * lateness is a touch larger than what is written down - the shift corrects the systematic part and
 * not the spread.
 */
export interface AlignmentCalibration {
    /** How late the model's boundaries sit against the voice, in milliseconds. Subtracted. */
    shiftMs: number;
    /**
     * The smallest and largest offset in the same measurement - the range the anchors actually
     * spanned, not a percentile. With one narration per entry a percentile would be a fiction dressed
     * as a statistic; a minimum and a maximum are what was observed.
     */
    minMs: number;
    maxMs: number;
    measuredAt: string;
    method: string;
    narrations: number;
}

const ANCHOR_METHOD =
    'aligned word start minus an acoustic onset, 8 sentence-initial anchors frozen on narration16k.wav (first frame above 6% of peak after the nearest silence); one synthetic single-voice Arabic narration, 120 words';

/**
 * Keyed by model, then language. One narration per entry, and the entry says so: these are measured,
 * not averaged over a corpus, and the range beside the median shows how far a single word can land
 * from it.
 */
export const ALIGNMENT_CALIBRATIONS: Readonly<Record<string, Readonly<Record<string, AlignmentCalibration>>>> = {
    medium: {
        ar: {
            shiftMs: 270,
            minMs: 150,
            maxMs: 450,
            measuredAt: '2026-12-10',
            method: ANCHOR_METHOD,
            narrations: 1,
        },
    },
    small: {
        ar: {
            shiftMs: 150,
            minMs: 70,
            maxMs: 290,
            measuredAt: '2026-12-10',
            method: ANCHOR_METHOD,
            narrations: 1,
        },
    },
};

export interface CalibratedTiming {
    token: string;
    startSec: number;
    endSec: number;
}

export interface AppliedCalibration {
    wordTimings: CalibratedTiming[];
    /** The shift applied, in milliseconds. Zero when the language has not been measured. */
    calibrationMs: number;
    /** Names the entry that was applied, so a stored analysis never has to be re-read against a table. */
    calibrationId?: string;
}

export const alignmentCalibrationId = (
    model: string,
    language: string,
    calibration: AlignmentCalibration
): string => `${model}-${language}-${calibration.measuredAt.slice(0, 10)}`;

/**
 * Move the model's boundaries onto the voice, and never past the start of the narration or out of
 * order: a shift that would put a word before zero is clamped, and an end that a shift would drag
 * behind its own start is held at the start instead.
 */
export const applyAlignmentCalibration = (
    wordTimings: ReadonlyArray<CalibratedTiming>,
    options: {
        model: string;
        language?: string | null;
        table?: Readonly<Record<string, Readonly<Record<string, AlignmentCalibration>>>>;
    }
): AppliedCalibration => {
    const table = options.table ?? ALIGNMENT_CALIBRATIONS;
    const language = (options.language ?? '').trim().toLowerCase();
    // A narration tagged `ar-EG` is the same voice as `ar` for this purpose: the entries are keyed by
    // the language the anchors were measured on, and falling back to the primary subtag keeps a
    // regional tag from quietly skipping the calibration the language already has.
    const entries = table[options.model];
    const key = language ? (entries?.[language] ? language : language.split('-')[0]) : '';
    const calibration = key ? entries?.[key] : undefined;
    if (!calibration || !Number.isFinite(calibration.shiftMs) || calibration.shiftMs === 0) {
        return { wordTimings: [...wordTimings], calibrationMs: 0 };
    }
    const shiftSec = calibration.shiftMs / 1000;
    const round = (value: number): number => Number(value.toFixed(3));
    return {
        wordTimings: wordTimings.map((word) => {
            const startSec = Math.max(0, round(word.startSec - shiftSec));
            const endSec = Math.max(startSec, round(word.endSec - shiftSec));
            return { token: word.token, startSec, endSec };
        }),
        calibrationMs: calibration.shiftMs,
        calibrationId: alignmentCalibrationId(options.model, key, calibration),
    };
};
