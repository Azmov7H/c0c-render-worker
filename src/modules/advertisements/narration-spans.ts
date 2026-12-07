/**
 * Where the talking is in a user's own narration.
 *
 * An uploaded voice-over arrives as one file with no word timings, and the scenes engine needs to
 * know which stretch of it belongs to which scene. ffmpeg's silencedetect is the only tool that
 * finds the pauses without an aligner, so this module turns its log into the speech spans a plan
 * can cut on. It reads the log; it never runs ffmpeg, so it is testable without audio.
 */

export interface SilenceWindow {
    start: number;
    end: number;
}

export interface SpeechSpan {
    start: number;
    end: number;
}

export interface SpanOptions {
    /** A span shorter than this is a click or a breath, not a line of narration. */
    minSpeechSec?: number;
    /** A pause shorter than this stays inside one span: people breathe mid-sentence. */
    minGapSec?: number;
}

const DEFAULT_MIN_SPEECH_SEC = 0.4;
const DEFAULT_MIN_GAP_SEC = 0.25;

/**
 * The silence windows in a silencedetect log, in order.
 *
 * ffmpeg prints `silence_start: 1.234` when the quiet begins and
 * `silence_end: 2.345 | silence_duration: 1.111` when it ends. A start with no end means the file
 * ended while still quiet; that window runs to the end of the file, which the caller supplies.
 */
export const parseSilenceWindows = (log: string, totalSec?: number): SilenceWindow[] => {
    const windows: SilenceWindow[] = [];
    let open: number | null = null;
    for (const line of log.split(/\r?\n/u)) {
        const start = /silence_start:\s*(-?[0-9.]+)/u.exec(line);
        if (start) {
            const value = Number(start[1]);
            if (Number.isFinite(value) && value >= 0) open = value;
            continue;
        }
        const end = /silence_end:\s*(-?[0-9.]+)/u.exec(line);
        if (end && open !== null) {
            const value = Number(end[1]);
            if (Number.isFinite(value) && value > open) windows.push({ start: open, end: value });
            open = null;
        }
    }
    if (open !== null && totalSec !== undefined && totalSec > open) windows.push({ start: open, end: totalSec });
    return windows;
};

/**
 * The stretches that carry speech, which is the inverse of the silence in a file of known length.
 * Spans under `minSpeechSec` are dropped and pauses under `minGapSec` are closed up, so a speaker
 * who pauses for a breath still gets one span rather than two.
 */
export const speechSpans = (log: string, totalSec: number, options: SpanOptions = {}): SpeechSpan[] => {
    if (!(totalSec > 0)) return [];
    const minSpeech = options.minSpeechSec ?? DEFAULT_MIN_SPEECH_SEC;
    const minGap = options.minGapSec ?? DEFAULT_MIN_GAP_SEC;
    const windows = parseSilenceWindows(log, totalSec);

    const raw: SpeechSpan[] = [];
    let cursor = 0;
    for (const window of windows) {
        if (window.start > cursor) raw.push({ start: cursor, end: Math.min(window.start, totalSec) });
        cursor = Math.max(cursor, window.end);
    }
    if (cursor < totalSec) raw.push({ start: cursor, end: totalSec });

    const merged: SpeechSpan[] = [];
    for (const span of raw) {
        const last = merged[merged.length - 1];
        if (last && span.start - last.end < minGap) {
            last.end = span.end;
        } else {
            merged.push({ ...span });
        }
    }
    return merged
        .map((span) => ({ start: Number(span.start.toFixed(3)), end: Number(span.end.toFixed(3)) }))
        .filter((span) => span.end - span.start >= minSpeech);
};
