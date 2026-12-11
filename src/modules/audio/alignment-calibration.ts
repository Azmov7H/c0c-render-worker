/**
 * The shift a measured alignment needs before it is written down.
 *
 * A speech model's word boundaries sit slightly late against the voice it heard: the model reports
 * where a word landed in its own decode, and a caption that starts there reads behind the mouth. The
 * bench measured +297 ms median lateness against the provider's own boundaries, on one synthetic
 * single-voice Arabic narration - a hint, not a calibration.
 *
 * A constant lives here only when somebody measured it the way the design asks: a set of narrations
 * per language, verified against acoustic anchors in the audio rather than against the provider,
 * with the spread recorded beside the median. An entry says when it was measured and how, so a
 * reader can judge it. Shipping with no entry is the honest state: an uncalibrated language gets the
 * model's own times, and the panel says so plainly instead of being moved by a number nobody
 * validated.
 */
export interface AlignmentCalibration {
    /** How late the model's boundaries sit against the voice, in milliseconds. Subtracted. */
    shiftMs: number;
    p10Ms: number;
    p90Ms: number;
    measuredAt: string;
    method: string;
    narrations: number;
}

/** Keyed by model, then language. Empty until a language has been measured. */
export const ALIGNMENT_CALIBRATIONS: Readonly<Record<string, Readonly<Record<string, AlignmentCalibration>>>> = {};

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
    const calibration = language ? table[options.model]?.[language] : undefined;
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
        calibrationId: alignmentCalibrationId(options.model, language, calibration),
    };
};
