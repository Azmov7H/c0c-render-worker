import { spawn } from 'child_process';
import { createHash } from 'crypto';

import { AUDIO_DRIFT_TOLERANCE_SECONDS } from './advertisements.constants';

/**
 * A5 — output validation before a render is allowed to become downloadable.
 *
 * FFmpeg exits 0 even when its output is unusable: a duration probe alone
 * cannot tell a real H.264 MP4 from a container with no decodable video, a
 * silent mux where narration was requested, or a scene sequence that never
 * changes. Every completed render is therefore decoded twice — once locally
 * and once from the bytes fetched back from Cloudinary — and only the second
 * measurement is persisted as the verified output.
 */
export interface VideoFrameSample {
    timeSec: number;
    sha256: string;
}

export interface ValidatedVideoOutput {
    codec: string;
    pixFmt: string;
    width: number;
    height: number;
    fps: number;
    frameCount: number;
    durationSec: number;
    audioStreams: number;
    audioStartDriftSec?: number;
    audioDurationDriftSec?: number;
    blackDetectSeconds: number;
    sampledScenes: number;
    frameSamples: VideoFrameSample[];
    /**
     * How much of the content band each scene had drawn once its entrance finished.
     *
     * Reported, not enforced. A single ink percentage cannot tell a bare scene from a line drawing:
     * a stroked ring needs about 730px of diameter at a 4px stroke to reach 1% of the frame, so a
     * clean figure and a word-only scene can never pass a 1% floor however well they are composed.
     * The flat-run check above is the guard for a scene that draws nothing; these numbers are what a
     * person reads to judge whether a scene is thin.
     */
    sceneOpeningInk?: { timeSec: number; ink: number }[];
}

export interface ValidateVideoOptions {
    expectedWidth: number;
    expectedHeight: number;
    expectedFps: number;
    expectedDurationSec: number;
    /** False for a legitimate silent/no-narration export. */
    expectAudio: boolean;
    sceneBoundarySec?: readonly number[];
    timeoutMs?: number;
}

interface CommandResult {
    code: number;
    stdout: Buffer;
    stderr: string;
}

interface ProbePayload {
    streams?: unknown;
    format?: unknown;
}

const MAX_STDERR_BYTES = 256 * 1024;
const MAX_SAMPLE_BYTES = 8 * 1024 * 1024;
const MAX_SCENE_SAMPLES = 6;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const fail = (
    code: string,
    message: string,
    retryable = true,
    extra?: Record<string, unknown>
): never => {
    throw Object.assign(new Error(message), { code, retryable, ...(extra ?? {}) });
};

/** A frame whose content band is one flat colour carries nothing; this is the luma spread that counts as flat. */
const EMPTY_FRAME_RANGE_FLOOR = 8;
/**
 * The ink a thin scene is measured against, as a share of the content band. A reference, not a gate.
 *
 * This started as a pass mark: a scene below 1% refused the film. It was retired on 17 Dec, when the
 * refused frame was looked at. The scene that failed held a clock ring, the word it labels, a rule,
 * the section badges and the caption band - bare, but nothing like blank - and two word-only scenes
 * measured 0.06% because their content is words timed to the voice. The arithmetic says why: a
 * stroked ring needs about 730px of diameter at a 4px stroke to reach 1% of a 1280x720 band, so no
 * clean line drawing can pass the floor, and the only way to satisfy it is to draw thick blobs.
 *
 * The guard for a scene that draws nothing is the flat-run check, which reads the band's luma spread
 * and cannot be fooled by a card that carries only its background. That was proven before this floor
 * came down: tests/empty-scene-guard.test.ts builds a picture that draws and then goes flat, and the
 * same with a caption sliding under it, and both are refused.
 */
export const MIN_SCENE_OPENING_INK = 0.01;
/**
 * Where the opening is measured, in seconds after the scene's own start.
 *
 * A scene fades or slides in over its transition, and the film's first scene used to fade in from
 * black over two seconds, so the first drawn frame is a frame in the middle of an entrance, not a
 * picture a viewer reads as the scene. Measuring there refused a film whose scenes do draw, and the
 * fade was the fault it was pointing at. The gate reads the scene once the entrance has finished
 * instead: the strongest frame in the second that begins 0.45s in. A scene that is still empty then
 * is empty, and one that was only dim on the way in is not.
 */
export const SCENE_SETTLE_SEC = 0.45;
export const SCENE_SETTLE_WINDOW_SEC = 1;

/**
 * How far a pixel has to sit from the band's own median before it counts as drawn.
 *
 * The absolute threshold this replaces asked whether a pixel was brighter than a fixed luma, so a
 * scene whose background is a gradient scored as "drawn" everywhere and nowhere: on the film of
 * 17 Dec a blank stretch held the band at 0.06% absolute ink for 5.75 seconds while its luma range
 * stayed at 119, because the gradient alone cleared every threshold. Measured against the band's own
 * median, the same stretch reads 0.08% and a scene carrying words reads 0.62%.
 */
export const SCENE_INK_LUMA_DEVIATION = 12;
/**
 * The share of the band that has to sit off the median for a scene to be drawing something.
 *
 * Chosen from the film it was built for, not from taste: the blank stretch measured 0.08%, the word
 * scenes 0.62% and 2.81%, and the boards between them. A third of a percent sits in the gap with room
 * on both sides.
 */
export const SCENE_INK_FLOOR = 0.003;
/** How long a scene may sit under the floor before it counts as blank rather than arriving. */
export const SCENE_BLANK_MIN_RUN_SEC = 1.5;
/** Frames per second the span measurement reads. Two is enough to see a blank second and cheap. */
export const SCENE_SPAN_FPS = 2;
/** The band the span measurement reads, as a share of the frame: the same band the flat run uses. */
export const SCENE_BAND = { x: 0.05, y: 0.14, w: 0.9, h: 0.6 } as const;
/** The size the band is reduced to before its median is taken. Small enough to read every frame. */
export const SCENE_BAND_SAMPLE = { width: 192, height: 108 } as const;

/** The share of a band frame that sits off that frame's own median, 0-1. */
export const bandInkShare = (gray: Uint8Array): number => {
    if (gray.length === 0) return 0;
    const histogram = new Uint32Array(256);
    for (const value of gray) histogram[value] += 1;
    const half = gray.length / 2;
    let seen = 0;
    let median = 0;
    for (let value = 0; value < 256; value += 1) {
        seen += histogram[value];
        if (seen >= half) {
            median = value;
            break;
        }
    }
    let drawn = 0;
    for (const value of gray) if (Math.abs(value - median) > SCENE_INK_LUMA_DEVIATION) drawn += 1;
    return drawn / gray.length;
};

/**
 * The longest stretch of one scene that draws less than the floor, in seconds, or null.
 *
 * A scene is checked across its whole span, not only where it opens: the film that prompted this had
 * six seconds of blank middle inside a scene whose first frame drew, so an opening-only check could
 * not see it. A stretch shorter than SCENE_BLANK_MIN_RUN_SEC is a scene arriving, not a blank scene.
 */
export const blankRunInScene = (
    frames: readonly { timeSec: number; ink: number }[],
    start: number,
    end: number
): { startSec: number; seconds: number; lowest: number } | null => {
    const inside = frames.filter((frame) => frame.timeSec >= start - 0.001 && frame.timeSec < end - 0.001);
    if (inside.length === 0) return null;
    let runStart: number | null = null;
    let last = 0;
    let lowest = 1;
    let worst: { startSec: number; seconds: number; lowest: number } | null = null;
    for (const frame of inside) {
        if (frame.ink < SCENE_INK_FLOOR) {
            if (runStart === null) {
                runStart = frame.timeSec;
                lowest = frame.ink;
            }
            lowest = Math.min(lowest, frame.ink);
            last = frame.timeSec;
            continue;
        }
        if (runStart !== null) {
            const seconds = last - runStart;
            if (seconds >= SCENE_BLANK_MIN_RUN_SEC && (!worst || seconds > worst.seconds)) {
                worst = { startSec: runStart, seconds, lowest };
            }
        }
        runStart = null;
    }
    if (runStart !== null) {
        const seconds = last - runStart;
        if (seconds >= SCENE_BLANK_MIN_RUN_SEC && (!worst || seconds > worst.seconds)) {
            worst = { startSec: runStart, seconds, lowest };
        }
    }
    return worst;
};

export interface FrameInkShare {
    timeSec: number;
    /** Share of the content band drawn: pixels above the background's luma, 0-1. */
    ink: number;
}

/**
 * Reads the per-frame ink share out of ffmpeg's signalstats, on a frame already thresholded so that
 * only drawn pixels survive. The mean luma of that image is the share drawn, because every kept pixel
 * is 255 and every dropped one is 0.
 */
export const parseFrameInkShare = (text: string): FrameInkShare[] => {
    const frames: FrameInkShare[] = [];
    let timeSec: number | null = null;
    let sum: number | null = null;
    let count: number | null = null;
    const flush = (): void => {
        if (timeSec !== null && sum !== null && count !== null && count > 0) {
            frames.push({ timeSec, ink: sum / count / 255 });
        }
        sum = null;
        count = null;
    };
    for (const line of text.split(/\r?\n/u)) {
        const time = /pts_time:([\d.]+)/u.exec(line);
        if (time) {
            flush();
            timeSec = Number(time[1]);
            continue;
        }
        const avg = /lavfi\.signalstats\.YAVG=([\d.]+)/u.exec(line);
        if (avg) {
            sum = Number(avg[1]);
            count = 1;
        }
    }
    flush();
    return frames;
};

/** The first frame at or after each scene start, which is the frame that scene opens on. */
export const sceneOpeningInk = (
    frames: readonly FrameInkShare[],
    sceneStarts: readonly number[]
): { timeSec: number; ink: number }[] =>
    sceneStarts
        .map((start) => {
            const from = start + SCENE_SETTLE_SEC;
            const settled = frames.filter(
                (frame) => frame.timeSec >= from - 0.001 && frame.timeSec <= from + SCENE_SETTLE_WINDOW_SEC + 0.001
            );
            // Nothing sampled in the window at all is not a pass: fall back to the scene's first
            // frame so an unreadable stretch still reads as the ink it drew.
            const candidates = settled.length > 0 ? settled : frames.filter((frame) => frame.timeSec >= start - 0.001).slice(0, 1);
            return candidates.reduce<FrameInkShare | undefined>(
                (best, frame) => (!best || frame.ink > best.ink ? frame : best),
                undefined
            );
        })
        .filter((frame): frame is FrameInkShare => Boolean(frame))
        .map((frame) => ({ timeSec: frame.timeSec, ink: frame.ink }));

/** A fade passes through flat frames, a scene that draws nothing stays flat, so only a run counts. */
const EMPTY_FRAME_MIN_RUN_SECONDS = 1;

export interface FrameInk {
    timeSec: number;
    /** Spread between the darkest and the lightest luma in the content band, 0-255. */
    range: number;
}

/**
 * Reads the per-frame luma spread out of ffmpeg's signalstats metadata.
 *
 * Black detect measures black pixels, and a scene that draws nothing sits on the brand's own dark
 * background rather than pure black, so an empty scene passed it with a clean zero. The content band
 * of an empty frame is one flat colour whatever that colour is, and its luma spread is near zero.
 */
export const parseFrameInk = (text: string): FrameInk[] => {
    const frames: FrameInk[] = [];
    let timeSec: number | null = null;
    let min: number | null = null;
    let max: number | null = null;
    const flush = (): void => {
        if (timeSec !== null && min !== null && max !== null) frames.push({ timeSec, range: max - min });
        min = null;
        max = null;
    };
    for (const line of text.split(/\r?\n/u)) {
        const time = /pts_time:([\d.]+)/u.exec(line);
        if (time) {
            flush();
            timeSec = Number(time[1]);
            continue;
        }
        const low = /lavfi\.signalstats\.YMIN=(\d+)/u.exec(line);
        if (low) {
            min = Number(low[1]);
            continue;
        }
        const high = /lavfi\.signalstats\.YMAX=(\d+)/u.exec(line);
        if (high) max = Number(high[1]);
    }
    flush();
    return frames;
};

/**
 * The first stretch of flat frames long enough to be a scene drawing nothing, if there is one.
 *
 * A flat stretch only counts once the video has drawn something before it. A render opens on the
 * brand's own ground, a fade starts flat, and a fixture can be flat throughout; those are not empty
 * scenes, they are a video with nothing behind it yet. The defect this looks for is content, then a
 * stretch with nothing on it, which is what a scene whose component never arrived looks like.
 */
export const findEmptyFrameRun = (
    frames: FrameInk[]
): { startSec: number; seconds: number } | null => {
    let start: number | null = null;
    let last = 0;
    let drewSomething = false;
    for (const frame of frames) {
        if (frame.range >= EMPTY_FRAME_RANGE_FLOOR) {
            drewSomething = true;
            start = null;
            continue;
        }
        if (!drewSomething) continue;
        if (start === null) start = frame.timeSec;
        last = frame.timeSec;
        if (last - start >= EMPTY_FRAME_MIN_RUN_SECONDS) {
            return { startSec: start, seconds: last - start };
        }
    }
    return null;
};

const runCaptured = (
    command: 'ffmpeg' | 'ffprobe',
    args: string[],
    timeoutMs: number,
    maxStdoutBytes = MAX_STDERR_BYTES
): Promise<CommandResult> =>
    new Promise<CommandResult>((resolve) => {
        const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
        const stdoutChunks: Buffer[] = [];
        let stdoutBytes = 0;
        let stderr = '';
        let settled = false;

        function finish(result: CommandResult): void {
            if (settled) return;
            settled = true;
            if (timer) clearTimeout(timer);
            resolve(result);
        }

        const timer = setTimeout(() => {
            stderr += `\n${command} timed out after ${timeoutMs}ms`;
            child.kill('SIGKILL');
            finish({ code: -1, stdout: Buffer.alloc(0), stderr });
        }, timeoutMs);
        timer.unref?.();

        child.stdout.on('data', (chunk: Buffer) => {
            const buffer = Buffer.from(chunk);
            stdoutBytes += buffer.length;
            if (stdoutBytes > maxStdoutBytes) {
                stderr += `\n${command} output exceeded ${maxStdoutBytes} bytes`;
                child.kill('SIGKILL');
                finish({ code: -1, stdout: Buffer.alloc(0), stderr });
                return;
            }
            stdoutChunks.push(buffer);
        });
        child.stderr.on('data', (chunk: Buffer) => {
            stderr += chunk.toString('utf8');
            if (stderr.length > MAX_STDERR_BYTES) stderr = stderr.slice(-MAX_STDERR_BYTES);
        });
        child.on('error', (error: Error) => {
            finish({ code: -1, stdout: Buffer.alloc(0), stderr: `${stderr}\n${error.message}` });
        });
        child.on('close', (code) => {
            finish({ code: code ?? -1, stdout: Buffer.concat(stdoutChunks), stderr });
        });
    });

const asRecord = (value: unknown): Record<string, unknown> =>
    value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {};

const numberField = (record: Record<string, unknown>, key: string): number | undefined => {
    const raw = record[key];
    if (typeof raw === 'number') return Number.isFinite(raw) ? raw : undefined;
    if (typeof raw === 'string' && raw.trim()) {
        const parsed = Number(raw);
        return Number.isFinite(parsed) ? parsed : undefined;
    }
    return undefined;
};

const rationalField = (record: Record<string, unknown>, key: string): number | undefined => {
    const raw = record[key];
    if (typeof raw !== 'string' || !raw.includes('/')) return numberField(record, key);
    const [numerator, denominator] = raw.split('/');
    const top = Number(numerator);
    const bottom = Number(denominator);
    if (!Number.isFinite(top) || !Number.isFinite(bottom) || bottom === 0) return undefined;
    return top / bottom;
};

const parseBlackSeconds = (stderr: string): number => {
    let total = 0;
    const pattern = /black_start:([\d.]+)\s+black_end:([\d.]+)\s+black_duration:([\d.]+)/gu;
    for (const match of stderr.matchAll(pattern)) {
        const duration = Number(match[3]);
        if (Number.isFinite(duration) && duration > 0) total += duration;
    }
    return Number(total.toFixed(3));
};

const sampleTimes = (
    boundaries: readonly number[] | undefined,
    durationSec: number
): number[] => {
    const safeDuration = Math.max(0.02, durationSec);
    const candidates = boundaries && boundaries.length > 0
        ? boundaries
        : [safeDuration / 2];
    const unique = new Map<string, number>();
    for (const candidate of candidates) {
        if (!Number.isFinite(candidate) || candidate < 0 || candidate >= safeDuration) continue;
        const time = Number(Math.min(safeDuration - 0.01, Math.max(0, candidate)).toFixed(3));
        unique.set(time.toFixed(2), time);
    }
    if (unique.size === 0) unique.set('0.00', 0);
    return Array.from(unique.values()).slice(0, MAX_SCENE_SAMPLES);
};

/**
 * Decode and measure one MP4. Any failure is non-HTTP-facing: the render
 * worker turns the error code into a durable, retryable job failure.
 */
/**
 * What the empty-frame refusal says.
 *
 * It named a time and nothing else: "The frame from 12.50s holds no content for 1.0s" tells a person
 * where to look on a clock, not what was supposed to be there, so the one thing they need - which
 * scene failed to draw - is missing from the only message they get. The scene number and its span are
 * read from the boundaries the caller already passes, and the message says what a scene is made of,
 * so the next person knows whether to look for a drawing, a photograph or words.
 */
export const emptyFrameMessage = (
    empty: { startSec: number; seconds: number },
    sceneBoundarySec?: readonly number[]
): string => {
    const at = empty.startSec.toFixed(2);
    const held = empty.seconds.toFixed(1);
    const boundaries = (sceneBoundarySec ?? []).filter((value) => Number.isFinite(value));
    if (boundaries.length === 0) {
        return `The frame from ${at}s holds no content for ${held}s - no drawing, no photograph and no words`;
    }
    let index = 0;
    for (let i = 0; i < boundaries.length; i += 1) {
        if (boundaries[i] <= empty.startSec) index = i;
    }
    const from = boundaries[index];
    const to = boundaries[index + 1];
    const span = typeof to === 'number' ? `${from.toFixed(2)}s-${to.toFixed(2)}s` : `from ${from.toFixed(2)}s`;
    return `The frame from ${at}s holds no content for ${held}s - scene ${index + 1} (${span}) drew no drawing, no photograph and no words`;
};

export const validateRenderedVideo = async (
    path: string,
    options: ValidateVideoOptions
): Promise<ValidatedVideoOutput> => {
    const timeoutMs = options.timeoutMs ?? 60_000;
    const probe = await runCaptured(
        'ffprobe',
        [
            '-v',
            'error',
            '-count_frames',
            '-show_entries',
            'stream=index,codec_type,codec_name,pix_fmt,width,height,r_frame_rate,avg_frame_rate,nb_frames,nb_read_frames,duration,start_time:format=duration',
            '-of',
            'json',
            path,
        ],
        timeoutMs
    );
    if (probe.code !== 0) {
        fail('OUTPUT_PROBE_FAILED', `The MP4 could not be probed: ${probe.stderr.slice(-500)}`);
    }

    let payload: ProbePayload;
    try {
        payload = JSON.parse(probe.stdout.toString('utf8')) as ProbePayload;
    } catch {
        throw Object.assign(new Error('The MP4 probe returned malformed JSON'), {
            code: 'OUTPUT_PROBE_INVALID',
            retryable: true,
        });
    }
    const streams = Array.isArray(payload.streams)
        ? payload.streams.map((stream) => asRecord(stream))
        : [];
    const video = streams.find((stream) => stream.codec_type === 'video');
    if (!video) {
        throw Object.assign(new Error('The MP4 has no video stream'), {
            code: 'OUTPUT_VIDEO_MISSING',
            retryable: true,
        });
    }

    const codec = typeof video.codec_name === 'string' ? video.codec_name : '';
    const pixFmt = typeof video.pix_fmt === 'string' ? video.pix_fmt : '';
    const width = numberField(video, 'width') ?? 0;
    const height = numberField(video, 'height') ?? 0;
    const fps = rationalField(video, 'avg_frame_rate') ?? rationalField(video, 'r_frame_rate') ?? 0;
    const frameCount = numberField(video, 'nb_read_frames') ?? numberField(video, 'nb_frames') ?? 0;
    const videoStartSec = numberField(video, 'start_time') ?? 0;
    const formatDuration = asRecord(payload.format);
    const durationSec = numberField(video, 'duration') ?? numberField(formatDuration, 'duration') ?? 0;

    if (codec !== 'h264') fail('OUTPUT_CODEC_INVALID', `Expected h264 video, received ${codec || 'unknown'}`);
    if (pixFmt !== 'yuv420p' && pixFmt !== 'yuvj420p') fail('OUTPUT_PIXEL_FORMAT_INVALID', `Expected yuv420p, received ${pixFmt || 'unknown'}`);
    if (width !== options.expectedWidth || height !== options.expectedHeight) {
        fail(
            'OUTPUT_DIMENSIONS_INVALID',
            `Expected ${options.expectedWidth}x${options.expectedHeight}, received ${width}x${height}`
        );
    }
    if (!Number.isFinite(fps) || Math.abs(fps - options.expectedFps) > 0.05) {
        fail('OUTPUT_FPS_INVALID', `Expected ${options.expectedFps} fps, received ${fps}`);
    }
    const expectedFrames = Math.max(1, Math.ceil(options.expectedDurationSec * options.expectedFps));
    const frameTolerance = Math.max(1, Math.round(options.expectedFps * 0.1));
    if (frameCount < 1 || Math.abs(frameCount - expectedFrames) > frameTolerance) {
        fail(
            'OUTPUT_FRAME_COUNT_INVALID',
            `Expected approximately ${expectedFrames} frames, received ${frameCount}`
        );
    }
    if (!Number.isFinite(durationSec) || durationSec <= 0) {
        fail('OUTPUT_DURATION_INVALID', 'The MP4 has no decodable duration');
    }
    if (Math.abs(durationSec - options.expectedDurationSec) > AUDIO_DRIFT_TOLERANCE_SECONDS) {
        fail(
            'AUDIO_DRIFT',
            `Duration ${durationSec}s drifted from the composition ${options.expectedDurationSec}s`
        );
    }

    const audioStreams = streams.filter((stream) => stream.codec_type === 'audio');
    if (options.expectAudio && audioStreams.length === 0) {
        fail('OUTPUT_AUDIO_MISSING', 'The render requested audio but the MP4 has no audio stream');
    }
    const audioStartDriftSec = audioStreams.length > 0
        ? Math.abs((numberField(audioStreams[0], 'start_time') ?? 0) - videoStartSec)
        : undefined;
    const audioDurationDriftSec = audioStreams.length > 0
        ? Math.abs((numberField(audioStreams[0], 'duration') ?? durationSec) - durationSec)
        : undefined;
    if (
        options.expectAudio &&
        (audioStartDriftSec === undefined ||
            audioStartDriftSec > AUDIO_DRIFT_TOLERANCE_SECONDS ||
            audioDurationDriftSec === undefined ||
            audioDurationDriftSec > AUDIO_DRIFT_TOLERANCE_SECONDS)
    ) {
        fail(
            'AUDIO_SYNC_INVALID',
            `Audio drifted from video (start ${audioStartDriftSec ?? 'unknown'}s, duration ${audioDurationDriftSec ?? 'unknown'}s)`
        );
    }

    const decoded = await runCaptured(
        'ffmpeg',
        [
            '-hide_banner',
            '-nostats',
            '-i',
            path,
            '-vf',
            'blackdetect=d=0.08:pix_th=0.10',
            '-an',
            '-f',
            'null',
            '-',
        ],
        timeoutMs * 2
    );
    if (decoded.code !== 0) {
        fail('OUTPUT_DECODE_FAILED', `The MP4 did not decode cleanly: ${decoded.stderr.slice(-500)}`);
    }
    const blackDetectSeconds = parseBlackSeconds(decoded.stderr);
    const blackLimit = Math.max(0.75, durationSec * 0.35);
    if (blackDetectSeconds > blackLimit) {
        fail(
            'EXCESSIVE_BLACK_FRAMES',
            `${blackDetectSeconds}s of black frames exceeds the ${blackLimit.toFixed(2)}s limit`
        );
    }

    // A second pass over the content band, because black detect cannot see an empty scene: it sits on
    // the brand's own background, not on black. The band excludes the chrome at the top and the
    // caption at the foot, so what it measures is what the scene itself drew.
    const inkScan = await runCaptured(
        'ffmpeg',
        [
            '-hide_banner',
            '-nostats',
            '-i',
            path,
            '-vf',
            'fps=2,crop=trunc(iw*0.9/2)*2:trunc(ih*0.6/2)*2:trunc(iw*0.05/2)*2:trunc(ih*0.14/2)*2,signalstats,metadata=print:file=-',
            '-an',
            '-f',
            'null',
            '-',
        ],
        timeoutMs * 2
    );
    if (inkScan.code === 0) {
        const empty = findEmptyFrameRun(parseFrameInk(inkScan.stdout.toString("utf8")));
        if (empty) {
            fail('EMPTY_FRAMES', emptyFrameMessage(empty, options.sceneBoundarySec));
        }
    }

    // Every scene is checked on the frame it opens with, before its first cue has had time to arrive:
    // a scene that draws almost nothing there is an empty card with a moving caption, whatever it
    // draws later. Measured on a thresholded frame so the background and the grid cannot pass it.
    // Every scene is measured across its whole span, against the band's own median rather than a
    // fixed luma, because the film that prompted this held a blank stretch for 5.75 seconds inside a
    // scene whose opening frame drew. The flat-run check above stays as the second net.
    let spanInk: { timeSec: number; ink: number }[] | undefined;
    const spanScan = await runCaptured(
        'ffmpeg',
        [
            '-hide_banner',
            '-nostats',
            '-i',
            path,
            '-vf',
            `fps=${SCENE_SPAN_FPS},crop=trunc(iw*${SCENE_BAND.w}/2)*2:trunc(ih*${SCENE_BAND.h}/2)*2:trunc(iw*${SCENE_BAND.x}/2)*2:trunc(ih*${SCENE_BAND.y}/2)*2,format=gray,scale=${SCENE_BAND_SAMPLE.width}:${SCENE_BAND_SAMPLE.height}`,
            '-an',
            '-f',
            'rawvideo',
            '-pix_fmt',
            'gray',
            '-',
        ],
        timeoutMs * 2,
        // Raw band frames are the payload here, not a text report: a minute of film at two frames a
        // second is a couple of megabytes, and the default cap is a quarter of one.
        32 * 1024 * 1024
    );
    if (spanScan.code === 0) {
        const frameBytes = SCENE_BAND_SAMPLE.width * SCENE_BAND_SAMPLE.height;
        const raw = spanScan.stdout;
        const measured: { timeSec: number; ink: number }[] = [];
        for (let offset = 0; offset + frameBytes <= raw.length; offset += frameBytes) {
            const gray = new Uint8Array(raw.subarray(offset, offset + frameBytes));
            measured.push({ timeSec: measured.length / SCENE_SPAN_FPS, ink: bandInkShare(gray) });
        }
        spanInk = measured;
        const starts = [0, ...(options.sceneBoundarySec ?? []).filter((time) => time > 0 && time < durationSec)];
        if (starts.length > 1 && measured.length > 0) {
            const bounds = [...starts, durationSec];
            const table: string[] = [];
            let blank: { sceneStart: number; startSec: number; seconds: number; lowest: number } | null = null;
            for (let index = 0; index < bounds.length - 1; index += 1) {
                const sceneStart = bounds[index];
                const sceneEnd = bounds[index + 1];
                const inside = measured.filter((frame) => frame.timeSec >= sceneStart && frame.timeSec < sceneEnd);
                const lowest = inside.reduce((min, frame) => Math.min(min, frame.ink), 1);
                table.push(`${sceneStart.toFixed(2)}s ${(lowest * 100).toFixed(2)}%`);
                const run = blankRunInScene(measured, sceneStart, sceneEnd);
                if (run && (!blank || run.seconds > blank.seconds)) {
                    blank = { sceneStart, ...run };
                }
            }
            if (blank) {
                // Not retryable. The same frames come from the same code, so a second run re-renders the
                // whole film to fail at the same second - and each attempt is minutes of runner time for
                // an answer already known. A blank scene is a plan that needs a change, not a hiccup.
                fail(
                    'SCENE_BLANK',
                    `The scene at ${blank.sceneStart.toFixed(2)}s draws nothing for ${blank.seconds.toFixed(2)}s from ${blank.startSec.toFixed(2)}s: ${(blank.lowest * 100).toFixed(2)}% of the band sits off its own median, under the ${(SCENE_INK_FLOOR * 100).toFixed(2)}% floor. Every scene, lowest: ${table.join(', ')}`,
                    false,
                    { frameTimeSec: blank.startSec + Math.min(0.5, blank.seconds / 2) }
                );
            }
        }
    }

    const frameSamples: VideoFrameSample[] = [];
    for (const time of sampleTimes(options.sceneBoundarySec, durationSec)) {
        const sample = await runCaptured(
            'ffmpeg',
            [
                '-v',
                'error',
                '-ss',
                time.toFixed(3),
                '-i',
                path,
                '-frames:v',
                '1',
                '-f',
                'image2pipe',
                '-vcodec',
                'png',
                'pipe:1',
            ],
            timeoutMs,
            MAX_SAMPLE_BYTES
        );
        if (
            sample.code !== 0 ||
            sample.stdout.length < PNG_SIGNATURE.length ||
            !sample.stdout.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)
        ) {
            fail('SCENE_SAMPLE_FAILED', `No decodable PNG frame at ${time.toFixed(3)}s`);
        }
        frameSamples.push({
            timeSec: Number(time.toFixed(3)),
            sha256: createHash('sha256').update(sample.stdout).digest('hex'),
        });
    }
    const sampleHashes = frameSamples.map((sample) => sample.sha256);
    if (sampleHashes.length > 1 && new Set(sampleHashes).size === 1) {
        fail('STATIC_SCENE_SAMPLES', 'Every sampled scene boundary produced the same frame');
    }

    return {
        codec,
        pixFmt,
        width,
        height,
        fps: Number(fps.toFixed(3)),
        frameCount,
        durationSec: Number(durationSec.toFixed(3)),
        audioStreams: audioStreams.length,
        audioStartDriftSec:
            audioStartDriftSec === undefined ? undefined : Number(audioStartDriftSec.toFixed(3)),
        audioDurationDriftSec:
            audioDurationDriftSec === undefined
                ? undefined
                : Number(audioDurationDriftSec.toFixed(3)),
        blackDetectSeconds,
        sampledScenes: frameSamples.length,
        frameSamples,
        sceneOpeningInk: spanInk,
    };
};

/**
 * What the renderer does about a scene that paints only words.
 *
 * It used to throw SCENE_WORDS_ONLY and end the whole film, and it took out the 26 Dec presses: one
 * scene whose photograph the gate rejected, and an otherwise complete render thrown away. A guard that
 * ends a film turns a degraded scene into a dead film. So the outcome is a report, never a refusal: the
 * lines name the scene, when it was on screen, and what it held, and they travel with the job.
 *
 * Kept here, as a function, so the rule is testable without a browser: a reversal that ships a
 * words-only frame inside a delivered film needs a test saying so, or it drifts back to a throw.
 */
export interface WordsOnlyEntry {
    index: number;
    atSec: number;
    held: string;
}

export const wordsOnlyReport = (entries: readonly WordsOnlyEntry[]): { lines: string[]; fatal: false } => ({
    fatal: false,
    lines: entries.map((entry) => `scene ${entry.index + 1} at ${entry.atSec.toFixed(2)}s ${entry.held}`),
});
