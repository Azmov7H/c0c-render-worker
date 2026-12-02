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

const fail = (code: string, message: string, retryable = true): never => {
    throw Object.assign(new Error(message), { code, retryable });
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
    };
};
