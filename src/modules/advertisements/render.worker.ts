/**
 * A5 — deterministic render worker.
 *
 * This process is deliberately separate from the API: a 30 s ad at 30 FPS is
 * 900 screenshots plus an FFmpeg encode, which does not fit inside a serverless
 * request. It polls the durable `AdvertisementRenderJob` collection, claims one
 * job atomically, captures frames from the SAME HTML document the preview uses,
 * muxes the voice-over, music bed and placed SFX with FFmpeg, uploads to
 * Cloudinary, and reports progress
 * and terminal state back through `renderService`.
 *
 * Run with:
 *   node -r ts-node/register/transpile-only src/modules/advertisements/render.worker.ts
 * or in the worker image:
 *   node dist/modules/advertisements/render.worker.js
 *
 * The image must contain Chromium (Playwright), FFmpeg/ffprobe and the pinned
 * Arabic/Latin fonts. `npx playwright install chromium` in the image is the
 * supported way to satisfy the first.
 */
/* global document, window, requestAnimationFrame, require, module */
import { spawn } from 'child_process';
import { createHash } from 'crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'fs/promises';
import { hostname } from 'os';
import { join } from 'path';
import { tmpdir } from 'os';
import type { Writable } from 'stream';

import { chromium } from 'playwright';

import { AudioSuggestion } from '../audio/audio.model';
import { Project } from '../projects/projects.model';
import { logger } from '../../shared/utils/logger';
import { storageService } from '../../shared/services/storage.service';
import { AdvertisementRenderJob, AdvertisementProject } from './advertisements.model';
import type { IAdvertisementRenderJob } from './advertisements.model';
import { advertisementsRepository } from './advertisements.repository';
import { renderService } from './render-queue';
import { parseMotionProject, type MotionProject } from './motion.schema';
import {
    compositionHash,
    compositionHashMatches,
    queuedCompositionMatches,
    scenesCompositionHash,
    scenesCompositionHashMatches,
} from './composition-hash';
import { assertExecutableMotionComposition } from './creative-direction';
import { chooseRenderDocument, mergeDurationSec, renderDocumentHtml, scenesPlanRefusal } from './render-document';
import { CARD_HEIGHT, CARD_SEEK_SEC, CARD_WIDTH, cardHtml } from './thumbnail-card';
import { assertSceneDocumentDrawable } from './scene-document-guard';
import { boardGateTargets, checkBoardFrame, frameFor, measureBoardFrame } from './scenes-board-gate';
import { clipPhotoRelevance, gateBackdrops, photoGateVerdicts } from './scene-backdrops';
import { renderScenesHtml } from './scenes-engine';
import { CUE_MIX_VOLUME, writeCueTrack } from './scenes-cues';
import { scenesVersionMismatch } from './scenes-version';
import { motionVersionMismatch } from './motion-version';
import { buildAudioMixArgs, type AudioLayer } from './scenes-audio-mix';
import { buildCaptionChunks, buildCaptionChunksFromPlan, isSentenceText, renderMotionHtml } from './motion-engine';
import { assertDistinctChunkIndexes, mergedDrawnWith, scenesMergePlan } from './merge-window';
import {
    captionsForRender,
    chunkStartSec,
    stripSpokenSentences,
    toCinematicFrame,
    windowCaptions,
} from './chunk-captions';
import { openingFor } from './opening';
import { deriveIdentity, parseIdentity } from './identity';
import { groundLumaOf, validateRenderedVideo, wordsOnlyReport, type ValidatedVideoOutput } from './render-validation';
import { isAllowedAssetUrl, MAX_NARRATION_BYTES } from './advertisements.constants';

const WORKER_ID =
    process.env.AD_RENDER_WORKER_ID ?? `${hostname()}-${process.pid}`;
const POLL_INTERVAL_MS = Number(process.env.AD_RENDER_POLL_MS ?? 2_000);
const SWEEP_INTERVAL_MS = Number(process.env.AD_RENDER_SWEEP_MS ?? 60_000);
const TEMP_ROOT = process.env.AD_RENDER_TMP_DIR ?? join(tmpdir(), 'ad-renders');
/** One frame out of an encoded render as a JPEG, and the reason when there is none. */
export const grabFrame = (path: string, timeSec: number): Promise<{ frame: Buffer | null; reason: string }> =>
    new Promise((resolve) => {
        const child = spawn('ffmpeg', [
            '-v',
            'error',
            '-ss',
            String(Math.max(0, timeSec)),
            '-i',
            path,
            '-frames:v',
            '1',
            '-f',
            'image2pipe',
            '-vcodec',
            'mjpeg',
            '-',
        ]);
        const chunks: Buffer[] = [];
        let stderr = '';
        child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
        child.stderr.on('data', (chunk: Buffer) => {
            stderr += chunk.toString('utf8');
        });
        child.on('error', (error: Error) => resolve({ frame: null, reason: error.message }));
        child.on('close', (code) =>
            resolve(
                chunks.length > 0
                    ? { frame: Buffer.concat(chunks), reason: '' }
                    : { frame: null, reason: `ffmpeg exited ${code}: ${stderr.trim().slice(-200) || 'no output'}` }
            )
        );
    });

const MAX_AUDIO_BYTES = MAX_NARRATION_BYTES;

const sleep = (ms: number): Promise<void> =>
    new Promise((resolve) => {
        const timer = setTimeout(resolve, ms);
        timer.unref?.();
    });

const sha = (value: string): string =>
    createHash('sha256').update(value).digest('hex').slice(0, 12);

const downloadAudio = async (
    url: string,
    directory: string,
    label = 'voice'
): Promise<{ path: string; contentType: string } | null> => {
    if (!isAllowedAssetUrl(url)) {
        let host = 'invalid-url';
        try {
            host = new URL(url).hostname;
        } catch {
            // keep the placeholder host
        }
        throw Object.assign(new Error(`Audio layer "${label}" host "${host}" is not allowlisted`), {
            code: 'AUDIO_URL_NOT_ALLOWED',
        });
    }
    const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
    if (!response.ok) {
        throw Object.assign(new Error(`Voice-over download failed (${response.status})`), {
            code: 'AUDIO_DOWNLOAD_FAILED',
        });
    }
    const contentLength = Number(response.headers.get('content-length') ?? 0);
    if (contentLength > MAX_AUDIO_BYTES) {
        throw Object.assign(new Error(`Voice-over exceeds the ${MAX_AUDIO_BYTES / (1024 * 1024)} MB cap`), {
            code: 'AUDIO_TOO_LARGE',
        });
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > MAX_AUDIO_BYTES) {
        throw Object.assign(new Error(`Voice-over exceeds the ${MAX_AUDIO_BYTES / (1024 * 1024)} MB cap`), {
            code: 'AUDIO_TOO_LARGE',
        });
    }
    const path = join(directory, `${label}-${sha(url)}.audio`);
    await writeFile(path, buffer);
    return {
        path,
        contentType: response.headers.get('content-type') ?? 'audio/mpeg',
    };
};

const runFfmpeg = async (
    args: string[],
    // eslint-disable-next-line no-unused-vars -- parameter name documents the callback contract
    onSpawn: (spawnedChild: ReturnType<typeof spawn>) => Promise<void>
): Promise<void> => {
    const child = spawn('ffmpeg', args, { stdio: ['pipe', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (chunk: Buffer) => {
        stderr += chunk.toString('utf8');
        if (stderr.length > 64 * 1024) stderr = stderr.slice(-64 * 1024);
    });

    const exited = new Promise<number>((resolve, reject) => {
        child.on('error', reject);
        child.on('close', (code) => resolve(code ?? -1));
    });

    try {
        await onSpawn(child);
        const code = await exited;
        if (code !== 0) {
            throw Object.assign(
                new Error(`FFmpeg exited with code ${code}: ${stderr.slice(-1200)}`),
                { code: 'ENCODER_ERROR' }
            );
        }
    } catch (error) {
        child.kill('SIGKILL');
        logger.error(`ffmpeg failed; stderr tail: ${stderr.slice(-800)}`);
        throw error;
    }
};

const DRAIN_TIMEOUT_MS = Number(process.env.AD_RENDER_DRAIN_TIMEOUT_MS ?? 60_000);

const waitForDrain = (stream: Writable): Promise<void> =>
    new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            stream.off('drain', onDrain);
            reject(
                Object.assign(new Error(`FFmpeg stopped reading frames for ${DRAIN_TIMEOUT_MS} ms`), {
                    code: 'ENCODER_STALLED',
                    retryable: true,
                })
            );
        }, DRAIN_TIMEOUT_MS);
        const onDrain = (): void => {
            clearTimeout(timer);
            resolve();
        };
        stream.once('drain', onDrain);
    });

const writeFrame = async (
    stdin: Writable,
    frame: Buffer
): Promise<void> => {
    if (!stdin.write(frame)) await waitForDrain(stdin);
};


const layerVolume = (row: { volume?: number; muted?: boolean; enabled?: boolean }): number => {
    if (row.muted || row.enabled === false) return 0;
    const value = Number(row.volume ?? 1);
    return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 1;
};

/**
 * Vision repair: load every current, playable audio layer for this project.
 * Narration stays the clock; music and SFX are mixed around it. Missing bytes
 * are skipped (the export manifest marks them missing), but a configured layer
 * whose bytes cannot be downloaded fails the render instead of silently
 * producing a video without the requested sound.
 */
/**
 * Join a long narration from its per-segment files.
 *
 * A single merged WAV stops being practical past roughly twenty minutes (the
 * cap above), and the voiceover run already stores every segment with its own
 * fileUrl. Only used when the merged file is too large: short narrations keep
 * the single-download path byte for byte.
 */
const joinNarrationSegments = async (
    segments: ReadonlyArray<{ index?: number; fileUrl?: string; status?: string }> | undefined,
    directory: string
): Promise<string | null> => {
    const urls = (segments ?? [])
        .filter((segment) => segment.fileUrl && segment.status !== 'failed')
        .slice()
        .sort((a, b) => Number(a.index ?? 0) - Number(b.index ?? 0))
        .map((segment) => String(segment.fileUrl));
    if (urls.length < 2) return null;
    const parts: string[] = [];
    for (let index = 0; index < urls.length; index += 1) {
        const part = await downloadAudio(urls[index], directory, `narration-part-${index + 1}`);
        if (!part) return null;
        parts.push(part.path);
    }
    const listPath = join(directory, 'narration-parts.txt');
    await writeFile(
        listPath,
        parts.map((part) => `file '${part.replace(/'/gu, "'\\''")}'`).join('\n'),
        'utf8'
    );
    const outPath = join(directory, 'narration-joined.wav');
    await runFfmpeg(
        ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', listPath, '-c:a', 'pcm_s16le', '-ar', '24000', '-ac', '1', outPath],
        async (child) => {
            child.stdin?.end();
        }
    );
    return outPath;
};

interface NarrationPartRow {
    index?: number;
    fileUrl?: string;
    status?: string;
}

/** The ordered parts a narration asset stores when its merged track was past the cap. */
const narrationSegmentsOf = (
    asset: { narrationSegments?: NarrationPartRow[] } | null
): NarrationPartRow[] | undefined =>
    asset?.narrationSegments?.length ? asset.narrationSegments : undefined;

const loadAudioLayers = async (
    ad: {
        audioAssetId?: unknown;
        projectId: unknown;
        voiceover?: { segments?: NarrationPartRow[] };
    },
    directory: string,
    /** The scenes project this render draws, when it draws one: it is where the cues come from. */
    scenesProject?: unknown
): Promise<AudioLayer[]> => {
    const projectId = ad.projectId;
    const isPlayable = { fileUrl: { $exists: true, $ne: null } } as const;

    const narration = ad.audioAssetId
        ? await AudioSuggestion.findOne({
              _id: ad.audioAssetId,
              projectId,
              isDeleted: false,
          }).lean()
        : await AudioSuggestion.findOne({
              projectId,
              isDeleted: false,
              ...isPlayable,
              $or: [{ assetType: 'narration' }, { assetType: { $exists: false } }],
          })
              .sort({ createdAt: -1 })
              .lean();

    const music = await AudioSuggestion.findOne({
        projectId,
        isDeleted: false,
        assetType: 'music',
        ...isPlayable,
    })
        .sort({ isCurrent: -1, createdAt: -1 })
        .lean();

    const sfx = await AudioSuggestion.findOne({
        projectId,
        isDeleted: false,
        assetType: 'sfx',
    })
        .sort({ isCurrent: -1, createdAt: -1 })
        .lean();

    const candidates: Array<{ url: string; volume: number; delayMs: number; label: string }> = [];
    let narrationPath: string | null = null;
    if (narration?.fileUrl) {
        try {
            narrationPath = (await downloadAudio(String(narration.fileUrl), directory, 'narration'))?.path ?? null;
        } catch (error) {
            // Past the cap the merged file cannot be fetched at all; the stored
            // segments can, and joining them gives the same narration.
            if ((error as { code?: string }).code !== 'AUDIO_TOO_LARGE') throw error;
            narrationPath = await joinNarrationSegments(
                narrationSegmentsOf(narration) ?? ad.voiceover?.segments,
                directory
            );
            if (!narrationPath) throw error;
        }
    }
    // A narration stored as parts has no merged file at all: the asset carries the
    // parts, and an ad rendered from an older voiceover record carries them itself.
    if (!narrationPath) {
        narrationPath = await joinNarrationSegments(
            narrationSegmentsOf(narration) ?? ad.voiceover?.segments,
            directory
        );
    }
    if (music?.fileUrl) {
        candidates.push({
            url: String(music.fileUrl),
            volume: layerVolume(music) * 0.35,
            delayMs: 0,
            label: 'music',
        });
    }
    const sfxVolume = sfx ? layerVolume(sfx) * 0.55 : 0;
    for (const file of sfx?.sfxFiles ?? []) {
        if (!file.fileUrl) continue;
        candidates.push({
            url: file.fileUrl,
            volume: sfxVolume,
            delayMs: Math.max(0, Math.round(file.atSec * 1000)),
            label: `sfx-${file.kind}`,
        });
    }

    const layers: AudioLayer[] = [];
    // A narration track that exists plays at full volume unless a linked
    // asset carries a volume of its own. Reading the volume only from the
    // asset mixed the joined segments at 0 and produced a silent render.
    const narrationVolume = narration ? layerVolume(narration) : narrationPath ? 1 : 0;
    if (narrationPath && narrationVolume > 0) {
        layers.push({ path: narrationPath, volume: narrationVolume, delayMs: 0 });
    }
    for (const candidate of candidates) {
        if (candidate.volume <= 0) continue;
        const downloaded = await downloadAudio(candidate.url, directory, candidate.label);
        if (!downloaded) continue;
        layers.push({ path: downloaded.path, volume: candidate.volume, delayMs: candidate.delayMs });
    }
    // The scene cues are one more layer under everything else: keystrokes, print feeds and thunks,
    // each already timed to the event the scene draws. They are computed from the same project the
    // render is drawing, so a cue cannot describe a moment the video does not show.
    const cuePath = scenesProject ? await writeCueTrack(scenesProject, directory) : null;
    if (cuePath) layers.push({ path: cuePath, volume: CUE_MIX_VOLUME, delayMs: 0 });
    return layers;
};

const preparePage = async (
    html: string,
    width: number,
    height: number
) => {
    const browser = await chromium.launch({
        headless: true,
        args: [
            '--no-sandbox',
            '--disable-dev-shm-usage',
            '--disable-gpu',
            '--font-render-hinting=none',
        ],
    });
    try {
        const page = await browser.newPage({
            viewport: { width, height },
            deviceScaleFactor: 1,
        });
        await page.setContent(html, { waitUntil: 'load', timeout: 30_000 });
        const failedImages = await page.evaluate(async () => {
            await document.fonts.ready;
            const failures: Array<{ src: string; detail: string }> = [];
            const images = Array.from(document.images);
            await Promise.all(
                images.map(
                    (image) =>
                        new Promise<void>((resolve) => {
                            const settle = () => {
                                // `complete` is also true after a decode/network
                                // error; naturalWidth === 0 catches failed bytes.
                                if (
                                    image.complete &&
                                    (image.naturalWidth <= 0 || image.naturalHeight <= 0)
                                ) {
                                    failures.push({
                                        src: image.currentSrc || image.src || '(missing src)',
                                        detail: `${image.naturalWidth}x${image.naturalHeight}`,
                                    });
                                }
                                resolve();
                            };
                            if (image.complete) {
                                settle();
                                return;
                            }
                            image.addEventListener('load', settle, { once: true });
                            image.addEventListener('error', settle, { once: true });
                        })
                )
            );
            return failures;
        });
        if (failedImages.length > 0) {
            throw Object.assign(
                new Error(
                    `Prepared image bytes could not be decoded: ${failedImages
                        .map((failure) => `${failure.src} (${failure.detail})`)
                        .join(', ')}`
                ),
                { code: 'RENDER_IMAGE_LOAD_FAILED', retryable: true }
            );
        }
        await page.waitForFunction(
            () => (window as unknown as { __ready?: boolean }).__ready === true,
            null,
            { timeout: 30_000 }
        );
        // The document refuses to play when it was drawn at one size and is being captured at
        // another, because that frame is cropped and reads as a layout bug in the product. Without
        // this check the guard would become the output: a video of the red banner.
        const mismatch = await page.evaluate(
            () => (window as unknown as { __STAGE_MISMATCH__?: { stage: number[]; viewport: number[] } }).__STAGE_MISMATCH__ ?? null
        );
        if (mismatch) {
            throw Object.assign(
                new Error(
                    `The scenes document was drawn for a ${mismatch.stage.join('x')} stage but the page is ` +
                        `${mismatch.viewport.join('x')}; this capture would be cropped.`
                ),
                { code: 'RENDER_STAGE_MISMATCH', retryable: false }
            );
        }
        return { browser, page };
    } catch (error) {
        await browser.close().catch(() => undefined);
        throw error;
    }
};

const FRAME_TIMEOUT_MS = Number(process.env.AD_RENDER_FRAME_TIMEOUT_MS ?? 30_000);

/** Reject instead of hanging forever when the page stops answering. */
const withFrameTimeout = async <T>(work: Promise<T>, frame: number): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(
            () =>
                reject(
                    Object.assign(new Error(`Frame ${frame} did not render within ${FRAME_TIMEOUT_MS} ms`), {
                        code: 'RENDER_FRAME_TIMEOUT',
                        retryable: true,
                    })
                ),
            FRAME_TIMEOUT_MS
        );
    });
    try {
        return await Promise.race([work, timeout]);
    } finally {
        if (timer) clearTimeout(timer);
    }
};

const seek = async (
    page: Awaited<ReturnType<typeof preparePage>>['page'],
    time: number
): Promise<void> => {
    await page.evaluate(async (seconds) => {
        const stage = window as unknown as {
            __seek(value: number): void;
            __seekSettled?: () => Promise<void>;
        };
        // eslint-disable-next-line no-unused-vars -- parameter name documents the seek contract
        stage.__seek(seconds);
        // A clip backdrop decodes asynchronously: the frame on screen is still the old one until
        // the engine's own seek reports done. Called immediately after __seek, which is what
        // queues the work it waits for.
        await stage.__seekSettled?.();
        await new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        );
    }, time);
};

/**
 * The brand name on the intro card is the advertisement's Project title: an Advertisement is a 1:1 child of its
 * Project and the title is the name the owner gave it (for a generation run, the project name they typed). The
 * advertisement itself carries no title, and a platform default must not be shown to users as their brand.
 */
export const brandNameFor = async (ad: { projectId?: unknown }): Promise<string | null> => {
    if (!ad.projectId) return null;
    const project = await Project.findById(ad.projectId).select('title').lean<{ title?: unknown }>();
    const title = typeof project?.title === 'string' ? project.title.trim() : '';
    return title ? title.slice(0, 80) : null;
};

/**
 * Merge job: join the finished chunk MP4s of one chunked render (lossless concat, stream copy)
 * and lay the whole-video audio mix on top. This job, not any chunk job, completes the
 * advertisement. The poster of the first chunk is reused: frame 0 of the joined video is the
 * same frame the first chunk rendered.
 */
const executeMergeJob = async (
    job: IAdvertisementRenderJob,
    ad: NonNullable<Awaited<ReturnType<typeof advertisementsRepository.findById>>>,
    directory: string
): Promise<void> => {
    const jobId = String(job._id);
    const chunkMeta = job.config.chunk as { index: number; count: number; groupId: string };
    const parsed = parseMotionProject(ad.motionProject);
    if (!parsed.success) {
        throw Object.assign(new Error('The composition is no longer valid'), {
            code: 'MOTION_COMPOSITION_INVALID',
            retryable: false,
        });
    }
    const motion: MotionProject = parsed.data;
    if (!compositionHashMatches(motion, job.config.compositionHash, job.config.videoStyle)) {
        throw Object.assign(
            new Error('The composition changed after this render was queued; start a new render.'),
            { code: 'COMPOSITION_CHANGED', retryable: false }
        );
    }

    const groupJobs = await AdvertisementRenderJob.find({
        advertisementId: ad._id,
        isDeleted: false,
        'config.chunk.groupId': chunkMeta.groupId,
        'config.chunk.merge': { $ne: true },
    })
        .sort({ 'config.chunk.index': 1 })
        .lean();
    const done = groupJobs.filter((candidate) => candidate.status === 'completed' && candidate.output?.mp4Url);
    const missing: number[] = [];
    for (let index = 0; index < chunkMeta.count; index += 1) {
        if (!done.some((candidate) => candidate.config.chunk?.index === index)) missing.push(index);
    }
    if (missing.length > 0) {
        throw Object.assign(
            new Error(`Waiting for chunk render(s) ${missing.join(', ')} of group ${chunkMeta.groupId}`),
            { code: 'CHUNKS_INCOMPLETE', retryable: true }
        );
    }

    assertDistinctChunkIndexes(done.map((chunkJob) => chunkJob.config.chunk!.index));
    await renderService.progress(jobId, { percent: 5, stage: 'merging', frame: 0, totalFrames: chunkMeta.count });

    const chunkPaths: string[] = [];
    for (const chunkJob of done) {
        const fetched = await storageService.fetchVideoBuffer(chunkJob.output!.mp4Url!, {
            timeoutMs: 60_000,
            maxBytes: 200 * 1024 * 1024,
        });
        const chunkPath = join(directory, `chunk-${chunkJob.config.chunk!.index}.mp4`);
        await writeFile(chunkPath, fetched.buffer);
        chunkPaths.push(chunkPath);
    }

    const listPath = join(directory, 'chunks.txt');
    await writeFile(listPath, chunkPaths.map((chunkPath) => `file '${chunkPath}'`).join('\n'));
    const joinedPath = join(directory, 'joined.mp4');
    await runFfmpeg(
        ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', joinedPath],
        async (child) => {
            child.stdin?.end();
        }
    );

    // The whole-video audio mix is laid on the joined video here, with the same intro shift the
    // first chunk rendered, so narration stays in sync with the scenes.
    const audioLayers = await loadAudioLayers(
        ad,
        directory,
        (ad as unknown as { scenesProject?: unknown }).scenesProject
    );
    // The merge is the whole video, so its length is the length of the document the chunks drew -
    // chosen here the same way the single-render path chooses it. It used to be the motion
    // composition's length whatever was drawn, so a scenes render whose narration runs 346.0s was
    // measured against 348.4s and the merge died on 72 missing frames after both chunks had rendered.
    // A merge job is queued with the last chunk's config, so its scenesOverride is that chunk's own
    // window, not the whole video. When every chunk carries its own scenes window, the chunks are
    // the source for the length, the intro and the scene boundaries: one document, one clock. The
    // scenes engine draws its own brand, so such a merge has no intro, exactly like a single render
    // of the same document.
    const scenesPlan = scenesMergePlan(
        done.map((chunkJob) => ({ index: chunkJob.config.chunk!.index, scenesOverride: chunkJob.config.scenesOverride }))
    );
    const brandName = await brandNameFor(ad);
    const introSec = scenesPlan ? 0 : brandName ? 2.4 : 0;
    const totalSec =
        scenesPlan?.totalSec ??
        mergeDurationSec({
            videoStyle: job.config.videoStyle,
            scenesProject:
                job.config.scenesOverride ?? (ad as unknown as { scenesProject?: unknown }).scenesProject,
            motionTotalDurationSec: motion.totalDurationSec,
            introSec,
        });
    const audioMix = buildAudioMixArgs(audioLayers, totalSec, introSec);
    const outputPath = join(directory, 'output.mp4');
    const mergeArgs = audioMix.filter
        ? [
              '-y', '-hide_banner', '-loglevel', 'error',
              '-i', joinedPath,
              ...audioMix.inputs,
              '-filter_complex', audioMix.filter,
              '-c:v', 'copy',
              ...audioMix.outputs,
              '-movflags', '+faststart',
              outputPath,
          ]
        : ['-y', '-hide_banner', '-loglevel', 'error', '-i', joinedPath, '-c', 'copy', '-an', '-movflags', '+faststart', outputPath];
    await runFfmpeg(mergeArgs, async (child) => {
        child.stdin?.end();
    });

    const sceneBoundarySec: number[] = scenesPlan ? [...scenesPlan.boundariesSec] : [];
    if (!scenesPlan) {
        let elapsed = introSec;
        for (const scene of motion.scenes.slice(0, -1)) {
            elapsed += scene.durationSec;
            if (elapsed > 0 && elapsed < totalSec) sceneBoundarySec.push(elapsed);
        }
    }
    const validationOptions = {
        expectedWidth: job.config.width,
        expectedHeight: job.config.height,
        expectedFps: job.config.fps,
        expectedDurationSec: totalSec,
        expectAudio: audioLayers.length > 0,
        sceneBoundarySec,
        timeoutMs: 60_000,
    };

    await renderService.progress(jobId, { percent: 96, stage: 'validating-video', frame: 0, totalFrames: chunkMeta.count });
    const localValidation = await validateRenderedVideo(outputPath, validationOptions);
    const videoBuffer = await readFile(outputPath);
    const localHash = createHash('sha256').update(videoBuffer).digest('hex');

    let uploadedVideo: { publicId: string } | null = null;
    try {
        const video = await storageService.uploadVideoBuffer(videoBuffer, {
            advertisementId: String(job.advertisementId),
            jobId,
            timeoutMs: 180_000,
        });
        uploadedVideo = video;
        const fetched = await storageService.fetchVideoBuffer(video.secureUrl, {
            timeoutMs: 60_000,
            maxBytes: 200 * 1024 * 1024,
        });
        const remoteBuffer = fetched.buffer;
        const remoteHash = createHash('sha256').update(remoteBuffer).digest('hex');
        if (remoteHash !== localHash || fetched.bytes !== videoBuffer.length) {
            throw Object.assign(new Error('Cloudinary did not return the uploaded MP4 bytes'), {
                code: 'CLOUDINARY_BYTES_MISMATCH',
                retryable: true,
            });
        }
        const verifiedPath = join(directory, 'verified.mp4');
        await writeFile(verifiedPath, remoteBuffer);
        const verified: ValidatedVideoOutput = await validateRenderedVideo(verifiedPath, validationOptions);
        const localFrameHashes = localValidation.frameSamples.map((sample) => sample.sha256).join(',');
        const verifiedFrameHashes = verified.frameSamples.map((sample) => sample.sha256).join(',');
        if (
            verified.codec !== localValidation.codec ||
            verified.pixFmt !== localValidation.pixFmt ||
            verified.frameCount !== localValidation.frameCount ||
            verified.durationSec !== localValidation.durationSec ||
            verified.blackDetectSeconds !== localValidation.blackDetectSeconds ||
            verifiedFrameHashes !== localFrameHashes
        ) {
            throw Object.assign(new Error('The verified Cloudinary MP4 differs from the local render'), {
                code: 'CLOUDINARY_VALIDATION_MISMATCH',
                retryable: true,
            });
        }

        const completed = await renderService.complete(jobId, {
            mp4Url: video.secureUrl,
            posterUrl: done[0]?.output?.posterUrl,
            // The merge has no document of its own: it reports what its chunks drew. A chunk that fell
            // back to the motion composition makes the whole video a motion video, and its reason is kept.
            ...mergedDrawnWith(
                done.map((chunkJob) => chunkJob.output as { drawnWith?: 'motion' | 'scenes'; drawFallbackReason?: string } | undefined),
                Boolean(scenesPlan)
            ),
            // The gate's lines live on the chunk that drew the picture, and the merge job's completion is
            // the one the API receives - so they were being thrown away with the chunks. They travel out
            // here the same way drawnWith does.
            ...(() => {
                const lines = done.flatMap((chunkJob) => ((chunkJob.output as { photoGate?: string[] } | undefined)?.photoGate ?? []));
                return lines.length ? { photoGate: lines } : {};
            })(),
            publicId: video.publicId,
            sizeBytes: videoBuffer.length,
            durationSec: verified.durationSec,
            width: verified.width,
            height: verified.height,
            fps: verified.fps,
            verification: {
                verifiedAt: new Date(),
                source: 'cloudinary',
                codec: verified.codec,
                pixFmt: verified.pixFmt,
                width: verified.width,
                height: verified.height,
                fps: verified.fps,
                durationSec: verified.durationSec,
                frameCount: verified.frameCount,
                audioStreams: verified.audioStreams,
                audioStartDriftSec: verified.audioStartDriftSec,
                audioDurationDriftSec: verified.audioDurationDriftSec,
                blackDetectSeconds: verified.blackDetectSeconds,
                sampledScenes: verified.sampledScenes,
                localSha256: localHash,
                remoteSha256: remoteHash,
                finalUrl: fetched.finalUrl,
                etag: fetched.etag,
                contentType: fetched.contentType,
                frameSamples: verified.frameSamples,
                remoteBytes: fetched.bytes,
            },
        });
        if (!completed) {
            logger.warn(`merge job ${jobId} completed after it was cancelled; output discarded`);
            await storageService.destroy(video.publicId, 'video');
            uploadedVideo = null;
        }
    } catch (error) {
        if (uploadedVideo) await storageService.destroy(uploadedVideo.publicId, 'video');
        throw error;
    }
};

export { photographPartFor } from './scene-photograph-parts';
import { photographPartFor as photographPartForUse } from './scene-photograph-parts';

export const executeRenderJob = async (
    job: IAdvertisementRenderJob
): Promise<void> => {
    const jobId = String(job._id);
    await mkdir(TEMP_ROOT, { recursive: true });
    const directory = await mkdtemp(join(TEMP_ROOT, `job-${jobId}-`));
    const outputPath = join(directory, 'output.mp4');
    let browser: Awaited<ReturnType<typeof preparePage>>['browser'] | null = null;

    // Declared outside the try so a failure can carry the gate's verdicts into the job record.
    const photoGate: string[] = [];
    /** Scenes that reached the frame painting only words; named in the job output instead of failing it. */
    let wordsOnlyScenes: string[] = [];
    try {
        const ad = await advertisementsRepository.findById(String(job.advertisementId));
        if (!ad) {
            throw Object.assign(new Error('The advertisement no longer exists'), {
                code: 'ADVERTISEMENT_NOT_FOUND',
                retryable: false,
            });
        }
        // One check, before the merge job dispatches and before any chunk draws: a job queued
        // against a different copy of the scenes engine would render a different video than the one
        // the API planned, so it fails here with both versions named rather than drawing anyway.
        const scenesVersionProblem = scenesVersionMismatch(job.config.scenesVersion);
        if (scenesVersionProblem) {
            throw Object.assign(new Error(scenesVersionProblem), { code: 'SCENES_VERSION_MISMATCH', retryable: false });
        }
        // The same check for the motion half: two copies of the motion files that disagree draw
        // different frames, and nothing caught that at run time before. Every version but the head is
        // refused now; a job one version back is the drift this guard exists for, not a deploy lag.
        const motionVersionProblem = motionVersionMismatch(job.config.motionEngineVersion);
        if (motionVersionProblem) {
            throw Object.assign(new Error(motionVersionProblem), { code: 'MOTION_VERSION_MISMATCH', retryable: false });
        }
        // A chunk job renders its own slice of the composition; everything else about the job
        // (project, brand, config) still comes from the parent advertisement.
        if (job.config.chunk?.merge) {
            await executeMergeJob(job, ad, directory);
            return;
        }
        const parsed = parseMotionProject(job.motionOverride ?? ad.motionProject);
        if (!parsed.success) {
            throw Object.assign(new Error('The composition is no longer valid'), {
                code: 'MOTION_COMPOSITION_INVALID',
                retryable: false,
            });
        }
        const motion: MotionProject = parsed.data;
        // A scenes job is pinned by the plan it draws, not by the motion timeline: the app queued a
        // scenes digest over the chunk's own project, so comparing it with a motion digest fails
        // every chunk of an animation or hybrid render before it draws a frame.
        const scenesOverride = job.config.scenesOverride;
        if (!queuedCompositionMatches(motion, scenesOverride, job.config.compositionHash, job.config.videoStyle)) {
            // The fingerprint belongs in the log, not in the sentence a person reads in the panel.
            const scenes = (motion as unknown as { scenes?: unknown[] }).scenes ?? [];
            logger.warn(
                `render job ${jobId}: composition digest mismatch ` +
                    `queued=${String(job.config.compositionHash).slice(0, 12)} ` +
                    `motion=${compositionHash(motion, job.config.videoStyle ?? 'images').slice(0, 12)} ` +
                    `override=${
                        scenesOverride
                            ? scenesCompositionHash(scenesOverride, job.config.videoStyle ?? 'images').slice(0, 12)
                            : 'none'
                    } ` +
                    `style=${job.config.videoStyle ?? 'images'} scenes=${scenes.length} pid=${process.pid}`
            );
            throw Object.assign(
                new Error('The composition changed after this render was queued; start a new render.'),
                { code: 'COMPOSITION_CHANGED', retryable: false }
            );
        }
        assertExecutableMotionComposition(motion);

        const chunk = job.config.chunk && !job.config.chunk.merge ? job.config.chunk : undefined;
        // Chunk jobs render silently: the merge job joins the chunks and lays the whole-video
        // audio mix on top, so per-chunk audio would double it.
        const audioLayers = chunk
            ? []
            : await loadAudioLayers(
                  ad,
                  directory,
                  job.config.scenesOverride ?? (ad as unknown as { scenesProject?: unknown }).scenesProject
              );
        // Brand identity: animated background, intro card and progress bar.
        // The intro shifts every scene and caption, so audio and the total
        // length shift by the same amount and stay in sync.
        // No Project title means no brand to show: the video renders without the branded intro (the engine's
        // unbranded output) rather than carrying a platform default as if it were the user's name.
        const brandName = chunk && chunk.index > 0 ? undefined : await brandNameFor(ad);
        // The project's own identity comes with the job: this video is drawn in that project's
        // palette and motion, not in one global look. Only a job from before identities existed
        // falls back to deriving one from the brand name.
        const jobIdentity = parseIdentity(job.config.identity);
        const identity = jobIdentity.success
            ? jobIdentity.data
            : brandName
              ? deriveIdentity({ name: brandName, language: motion.contentLanguage })
              : undefined;
        // The branded intro still needs a name to show: a project identity alone does not add 2.4s.
        const introEligible = Boolean(brandName);
        // One decision, made once, in one place: which document to draw and how long it must be.
        // A chunk that carries its own scenes window draws that window. A chunk with no window of
        // its own draws the motion composition, which is what chunked motion renders have always
        // done. The ad's whole scenes project is never handed to a chunk: that is the bug that made
        // every chunk redraw from t=0 and repeat the opening at the join.
        const chunkScenes = chunk ? job.config.scenesOverride : undefined;
        const renderDocument = chooseRenderDocument({
            videoStyle: chunk && !chunkScenes ? 'images' : job.config.videoStyle,
            // A plan the app had to complete (a hybrid plan with no photographs gets the ad's own
            // images behind its scenes) travels with the job and is what must be drawn.
            scenesProject: chunk
                ? chunkScenes
                : job.config.scenesOverride ?? (ad as unknown as { scenesProject?: unknown }).scenesProject,
            motionTotalDurationSec: motion.totalDurationSec,
            introSec: identity && introEligible ? 2.4 : 0,
            // The planner's own failure travels into the reason, so the sentence a person reads says
            // whether asking again will help instead of naming a state with no cause.
            plannerFailure: (ad as unknown as { drawFallbackReason?: string | null }).drawFallbackReason ?? null,
        });
        // A chunk forced onto the motion composition because it carries no window of its own is a
        // fallback too: the choice above never sees it, so its reason is made here and reported with
        // the render, or the ad asked for animation, got the composition and was told nothing.
        const forcedMotionReason =
            chunk && !chunkScenes && job.config.videoStyle && job.config.videoStyle !== 'images'
                ? `chunk ${chunk.index + 1}/${chunk.count} of a ${job.config.videoStyle} ad carries no scenes window of its own`
                : undefined;
        if (forcedMotionReason) {
            logger.warn(`render job ${jobId}: ${forcedMotionReason}, so it draws the motion composition`);
        }
        // The log comes from the same value that decides what is drawn, so the line and the pixels
        // can never disagree.
        if (renderDocument.fallbackReason) {
            logger.warn(
                `render job ${jobId}: requested the ${job.config.videoStyle} style but drew the motion composition (${renderDocument.fallbackReason})`
            );
        }
        // A plan, or no film. The choice above can still land on the motion composition for a style
        // that asked to be drawn, and drawing it is the substitution that has now happened twice: the
        // person gets a finished-looking film that is not the one the composer wrote, and the only
        // record is a warning line. The plan can also go missing between the queue and this point (a
        // re-plan unsets it), which is exactly why the refusal has to live here, at the last door
        // before a frame is drawn, and not only at the door that queued the job.
        const refusal = scenesPlanRefusal({
            ...(job.config.videoStyle ? { videoStyle: job.config.videoStyle } : {}),
            ...(renderDocument.fallbackReason ? { fallbackReason: renderDocument.fallbackReason } : {}),
            ...(forcedMotionReason ? { forcedMotionReason } : {}),
            plannerFailure: (ad as unknown as { drawFallbackReason?: string | null }).drawFallbackReason ?? null,
        });
        if (refusal) {
            logger.error(`render job ${jobId}: refusing to draw - ${refusal.message}`);
            // The reason goes on the advertisement as well as on the job: the job row is the record,
            // and the panel reads the ad. A refusal nobody can read is the same as a silent one.
            await AdvertisementProject.updateOne(
                { _id: job.advertisementId, isDeleted: false },
                { $set: { drawFallbackReason: refusal.message.slice(0, 500) } }
            ).catch((error: unknown) => {
                logger.warn(
                    `render job ${jobId}: its refusal could not be recorded on the ad (${(error as Error).message})`
                );
            });
            throw Object.assign(new Error(refusal.message), {
                code: refusal.code,
                retryable: false,
            });
        }
        const introSec = renderDocument.introSec;
        const totalSec = renderDocument.durationSec;
        const audioMix = buildAudioMixArgs(audioLayers, totalSec, introSec);
        // Captions come from the whole video's narration track, never from a chunk's own scenes: a
        // chunk takes the slice of that track which falls inside its window and shifts it to
        // chunk-local time. Passing no captions for a chunk made the engine fall back to each
        // scene's own sentence, so only the scenes the director happened to write a sentence into
        // were captioned, and a sentence the director reused was read twice.
        const narration = (
            ad as unknown as {
                audioAnalysis?: {
                    segments?: { startSec: number; endSec: number; text: string }[];
                    wordTimings?: { token: string; startSec: number; endSec: number }[];
                };
            }
        ).audioAnalysis;
        const narrationSegments = narration?.segments;
        const wholeMotion = parseMotionProject(ad.motionProject);
        const chunkFromSec = chunk
            ? chunkStartSec(wholeMotion.success ? wholeMotion.data.scenes : [], motion.scenes)
            : 0;
        // The pill is chunked from the document that is actually drawn, in its own clock. It used to
        // be chunked from the advertisement's raw analysis beside a separately prepared scenes
        // document, so the picture could follow measured word times while the caption still followed
        // an even spread of the analysis and the two disagreed by seconds. When a scenes plan is on
        // the job there is no fallback to the analysis: a scene's caption must not disagree with the
        // scene's own start.
        const drawnScenes = (job.config.scenesOverride ??
            (ad as unknown as { scenesProject?: { scenes?: unknown[] } }).scenesProject) as
            | { scenes?: unknown[] }
            | undefined;
        const captionsEnabled = job.config.captions !== false;
        const captionChunks = captionsEnabled
            ? windowCaptions(
                      drawnScenes?.scenes?.length
                          ? buildCaptionChunksFromPlan(drawnScenes.scenes as { words?: unknown }[])
                          : buildCaptionChunks(narrationSegments, narration?.wordTimings),
                      chunkFromSec,
                      chunkFromSec + motion.totalDurationSec
                  )
            : [];
        // With a caption band on the frame, the spoken sentence leaves the frame: it is written in
        // the band, and leaving it on the photograph as well reads as the same line twice.
        // A caption band under the frame means the band carries the words and the picture carries the
        // picture: the badge, the section label, the headline, the body paragraph and the shapes that
        // backed them all leave the frame. An ad that draws its caption over the picture keeps its
        // designed frame and only loses the lines the caption repeats.
        const bandActive = (job.config.captionBandPx ?? 0) > 0 && captionChunks.length > 0;
        const captioned = bandActive
            ? toCinematicFrame(motion)
            : captionChunks.length > 0
              ? stripSpokenSentences(
                    motion,
                    isSentenceText,
                    captionChunks.map((chunk) => chunk.text)
                )
              : { motion, removed: 0 };
        if (captioned.removed > 0) {
            logger.info(
                `render job ${jobId}: ${captioned.removed} spoken sentence layer(s) moved out of the frame into the caption band`
            );
        }
        // A photograph has to be a picture of its sentence, not of the film's subject. The library
        // answered on the words in its own caption, so a sentence about the atmosphere came back with a
        // desert road. CLIP scores the picture against the scene's sentence and against the film's other
        // sentences; the rule keeps it only when it clears a floor and beats the runner-up by a margin,
        // and a rejected picture leaves the scene on the film's ground rather than showing something else.
        let gatedBackdrops = job.config.backdrops;
        // A line even when there is nothing to say. The job's photoGate is an array, and an array's
        // default is empty, so "the gate ran and saw nothing" and "the gate never ran" read the same in
        // the record - which is the reporting failure this record exists to end.
        photoGate.push(`gate ran on ${Object.keys(job.config.backdrops ?? {}).length} resolved picture(s)`);
        try {
            const relevance = await clipPhotoRelevance({});
            if (relevance && job.config.backdrops) {
                // The scenes the document actually draws. Reading them off `motion` found none of the
                // queries the map is keyed by, so every picture was skipped as "no sentence for this
                // scene" - a mapping miss that read, in the record, like a considered verdict.
                // The plan the document carries is a ScenesProject, whose scenes sit one level down in
                // `scenes.scenes`; reading the wrapper's own values found no scene either and produced
                // the same skip. So unwrap every shape a document can carry - the plan itself, an array
                // of scenes, or a map of them - before looking for the sentence.
                type SceneEntry = { id?: string; narration?: string; backdrop?: { query?: string } };
                const rawScenes = ((renderDocument as unknown as { scenes?: unknown }).scenes ??
                    (motion as unknown as { scenes?: unknown }).scenes ??
                    []) as unknown;
                const sceneEntries = (raw: unknown): SceneEntry[] => {
                    if (Array.isArray(raw)) return raw as SceneEntry[];
                    const inner = (raw as { scenes?: unknown } | null | undefined)?.scenes;
                    if (Array.isArray(inner)) return inner as SceneEntry[];
                    return Object.values((raw ?? {}) as Record<string, SceneEntry>).filter(
                        (entry) => Boolean(entry) && typeof entry === 'object'
                    );
                };
                const sceneList = sceneEntries(rawScenes);
                // The gate scores each photograph against the English query it was retrieved for, not
                // against the scene's sentence: CLIP's text encoder is English and the sentences are
                // Arabic, so every score sat at the uniform baseline and the gate was noise. The plan
                // only has to say how many scenes and pictures reached it.
                photoGate.push(
                    `the plan reached the gate with ${sceneList.length} scene(s) and ${Object.keys(job.config.backdrops ?? {}).length} resolved picture(s)`
                );
                gatedBackdrops = await gateBackdrops(job.config.backdrops, relevance, photoGate);
                if (photoGate.length) logger.info(`render job ${jobId}: photograph relevance - ${photoGate.join('; ')}`);
            }
        } catch (error) {
            const reason = error instanceof Error ? error.message.slice(0, 120) : 'unknown';
            photoGate.push(`the gate did not run: ${reason}`);
            logger.info(`render job ${jobId}: the photograph gate was skipped (${reason})`);
        }
        // A gated-out photograph can leave a scene with nothing at all.
        //
        // The gate judges whether a picture fits the sentence, and a scene that draws nothing else has
        // no frame left when the answer is no - so the guard refused the whole film for that one frame,
        // three times on the pyramids film, while the photograph it was refused for sat in the job one
        // key away. Keeping that picture would show a frame the engine itself judged wrong, which is
        // the complaint the gate exists to answer. So the scene is DRAWN instead: its own longest word
        // as a chip, or a single band when it has no words at all. The record says which and why.
        type PlanScene = { id?: string; narration?: string; components?: unknown[]; backdrop?: { query?: string } };
        const planScenes = ((renderDocument as unknown as { scenes?: { scenes?: PlanScene[] } }).scenes?.scenes) ?? [];
        // A picture one scene already shows is not a second picture: a renamed query ("stone blocks 2")
        // can resolve to the same photograph as the scene before it, and a scene that draws nothing
        // else then repeats a frame AND reads flat when that photograph is dark. The first scene keeps
        // it; a later scene that would show it again is drawn instead.
        const firstUser = new Map<string, string>();
        for (const scene of planScenes) {
            const query = String(scene.backdrop?.query ?? '').trim();
            const url = query ? gatedBackdrops?.[query] : undefined;
            if (!url) continue;
            const owner = firstUser.get(url);
            if (!owner) firstUser.set(url, String(scene.id ?? '?'));
        }
        // A credit is drawn from the scene's own backdrop, and the gate drops the photograph from the
        // image map without touching it: five scenes of the 26 Dec film credited a photographer whose
        // photograph they no longer showed. The credit belongs to the picture, so it goes when the
        // picture goes.
        if (renderDocument.kind === 'scenes' && renderDocument.scenes) {
            let uncredited = 0;
            const scenesOfPlan = (renderDocument.scenes.scenes ?? []) as Array<{
                backdrop?: { query?: string; credit?: string; clipUrl?: string };
            }>;
            for (const scene of scenesOfPlan) {
                const query = String(scene.backdrop?.query ?? '').trim();
                if (!query || !scene.backdrop) continue;
                if (gatedBackdrops && gatedBackdrops[query]) continue;
                if (scene.backdrop.credit === undefined && scene.backdrop.clipUrl === undefined) continue;
                delete scene.backdrop.credit;
                delete scene.backdrop.clipUrl;
                uncredited += 1;
            }
            if (uncredited > 0) logger.info(`render job ${jobId}: ${uncredited} credit(s) removed with their photograph`);
        }
        // The lines below are added after the gate's only log call, so they are logged here: a fallback
        // that drew a scene instead of showing a picture is the difference between a frame and a hole,
        // and the record used to say nothing about it.
        const gateLinesBefore = photoGate.length;
        for (const scene of planScenes) {
            // The shape, not the absence of components. A stored plan can already carry a term chip
            // where its photograph was, and the old check read "has a component" as "draws" - so a
            // plan written before this fix kept its type-only frame and the film died on it. A plan is
            // data: a guard we fix has to make an existing plan render, not ask the user to re-plan.
            const kinds = (scene.components ?? []).map((component) => String((component as { kind?: unknown })?.kind ?? ''));
            const paintsInk = kinds.some((kind) => kind === 'figure' || kind === 'board' || kind === 'diagram');
            if (paintsInk) continue;
            const query = String(scene.backdrop?.query ?? '').trim();
            const url = query ? gatedBackdrops?.[query] : undefined;
            const repeats = Boolean(url) && firstUser.get(String(url)) !== String(scene.id ?? '?');
            if (url && !repeats) continue;
            const words = String(scene.narration ?? '').split(/\s+/).filter(Boolean);
            const longest = [...words].sort((a, b) => b.length - a.length)[0] ?? '';
            const text = longest.slice(0, 24);
            // A drawing, not type. The fallback here used to be the scene's longest word as a term chip,
            // and type in a band is exactly what the renderer's words-only guard refuses - so a scene
            // whose photograph the gate rejected could never render, and the film died at 126.91s
            // saying "1 scene(s) paint words and nothing else". A fallback has to produce something
            // every guard downstream accepts; a drawing does, and it is what the sentence is about.
            const part = photographPartForUse(scene.narration ?? '', words);
            scene.components = [
                {
                    kind: 'figure',
                    props: {
                        at: 0,
                        parts: [{ part, at: 0, x: 50, y: 58, scale: 1, ...(text ? { label: text } : {}) }],
                    },
                },
            ];
            photoGate.push(
                repeats
                    ? `drew ${scene.id ?? '?'} instead: its picture is one another scene already shows, so the scene is drawn and the frame carries no photograph`
                    : `drew ${scene.id ?? '?'} instead: the gate left no picture for a scene that draws nothing else, so it draws a ${part}${text ? ` labelled "${text}"` : ''}`
            );
        }
        const drewInstead = photoGate.slice(gateLinesBefore);
        if (drewInstead.length) logger.info(`render job ${jobId}: photographs dropped - ${drewInstead.join('; ')}`);
        const html = renderDocumentHtml({
            choice: renderDocument,
            motionHtml: () =>
                renderMotionHtml(captioned.motion, {
                    width: job.config.width,
                    height: job.config.height,
                    fps: job.config.fps,
                    autoplay: false,
                    watermark: job.config.watermark,
                    identity,
                    opening: openingFor(identity),
                    introSec,
                    // The app decided the strip: it knows the frame and the person's setting. With no
                    // captions drawn the engine ignores it and the picture takes the whole frame.
                    captionBandPx: job.config.captionBandPx,
                    // `false`, not an empty list: the ad switched captions off, and the engine
                    // must draw no band rather than fall back to the sentences it lifted.
                    captions: captionsForRender(captionsEnabled, captionChunks),
                }),
            scenesHtml: (scenes) =>
                renderScenesHtml(scenes, {
                    width: job.config.width,
                    height: job.config.height,
                    fps: job.config.fps,
                    // The photographs the app resolved when it queued the job: this process has no
                    // image provider of its own, and a backdrop scene without one screenshots as
                    // the theme's near-black ground.
                    images: gatedBackdrops,
                    // The user's own choice, carried on the job like the video style.
                    captions: job.config.captions !== false,
                    // The same strip the motion engine is handed, so a hybrid video and an images
                    // video put the caption in the same place under the picture.
                    captionBandPx: job.config.captionBandPx,
                    // The channel's own mark, from the identity that came with the job.
                    mark: identity?.mark?.text ?? null,
                }),
        });

        // Which document made this film. The scenes engine and the motion engine are two renderers, and
        // a frame nobody can explain has to start by saying which of them drew it.
        logger.info(
            `render job ${jobId}: the document is the ${renderDocument.kind} document (${Math.round(renderDocument.durationSec)}s)`
        );
        // RENDER_DUMP_HTML=1 writes the page this worker screenshots, so a frame can be traced to an
        // element instead of to a theory. Off by default, and the workflow uploads the file when it
        // exists. Nothing about the render changes when it is unset.
        if (process.env.RENDER_DUMP_HTML === '1') {
            try {
                const dumpPath = `render-document-${jobId}.html`;
                await writeFile(dumpPath, html, 'utf8');
                logger.info(`render job ${jobId}: wrote the render document to ${dumpPath} (${html.length} bytes)`);
            } catch (error) {
                logger.warn(
                    `render job ${jobId}: the render document could not be written (${error instanceof Error ? error.message : 'unknown'})`
                );
            }
        }

        const prepared = await preparePage(html, job.config.width, job.config.height);
        browser = prepared.browser;
        const page = prepared.page;
        // The channel mark is the one element on the frame that is neither the sentence nor the
        // photograph, and it went missing from two films while the engine that draws it was right.
        // Assert the input and the box here, at the renderer, rather than inferring either from the
        // engine's version: a mark passed and not found on the page is a defect in this path, and a
        // mark not passed is a defect upstream of it.
        if (renderDocument.kind === 'scenes') {
            const markText = identity?.mark?.text ?? null;
            const markBox = await page
                .evaluate(() => {
                    const node = document.getElementById('channel-mark');
                    if (!node) return null;
                    const box = node.getBoundingClientRect();
                    const style = getComputedStyle(node);
                    return {
                        left: Math.round(box.left),
                        top: Math.round(box.top),
                        width: Math.round(box.width),
                        opacity: Number(style.opacity),
                        display: style.display,
                        viewport: `${window.innerWidth}x${window.innerHeight}`,
                    };
                })
                .catch(() => null);
            logger.info(
                `render scenes: mark=${JSON.stringify(markText)} frame=${job.config.width}x${job.config.height} box=${
                    markBox ? JSON.stringify(markBox) : 'no #channel-mark element'
                }`
            );
            if (markText && !markBox) {
                logger.warn('render scenes: a mark was passed and the page has no #channel-mark element');
            }
        }
        // The page itself, when the dump was asked for. The html says what the document is; this says
        // what Chrome actually paints, which is the difference between an element that exists and an
        // element on the frame. One capture, mid-film, from the same browser that makes the film.
        if (process.env.RENDER_DUMP_HTML === '1') {
            try {
                const probeSec = Math.max(0.5, Math.min(renderDocument.durationSec / 2, renderDocument.durationSec));
                await seek(page, probeSec);
                const png = await page.screenshot({ type: 'png' });
                const pngPath = `render-document-${jobId}.png`;
                await writeFile(pngPath, png);
                logger.info(`render job ${jobId}: wrote the page at ${probeSec.toFixed(2)}s to ${pngPath} (${png.length} bytes)`);
            } catch (error) {
                logger.warn(
                    `render job ${jobId}: the page could not be captured (${error instanceof Error ? error.message : 'unknown'})`
                );
            }
        }
        if (renderDocument.kind === 'scenes' && renderDocument.scenes) {
            await assertSceneDocumentDrawable(
                page,
                renderDocument.scenes,
                (job.config as { captionOnlyScenes?: string[] }).captionOnlyScenes ?? []
            );
        }

        const totalFrames = Math.max(
            1,
            Math.ceil(totalSec * job.config.fps)
        );
        await renderService.progress(jobId, {
            percent: 1,
            stage: 'rendering',
            frame: 0,
            totalFrames,
        });

        // The frames a quantity board has to answer for: the one where its number must be on the
        // picture, and the one just before it, where nothing of the board may show yet. Measured
        // from the frame the render is about to encode, because a DOM read cannot tell a card with a
        // number from a card with a hole where the number goes.
        const boardGates = new Map<number, { target: ReturnType<typeof boardGateTargets>[number]; expectAbsent: boolean }[]>();
        if (renderDocument.kind === 'scenes' && renderDocument.scenes) {
            const push = (frame: number, gate: { target: ReturnType<typeof boardGateTargets>[number]; expectAbsent: boolean }) => {
                if (frame < 0 || frame >= totalFrames) return;
                const list = boardGates.get(frame) ?? [];
                list.push(gate);
                boardGates.set(frame, list);
            };
            for (const target of boardGateTargets(renderDocument.scenes)) {
                push(frameFor(target.atSec, job.config.fps), { target, expectAbsent: false });
                if (target.beforeSec !== null) {
                    push(frameFor(target.beforeSec, job.config.fps), { target, expectAbsent: true });
                }
            }
        }

        const startedAt = Date.now();
        logger.info(`render job ${jobId}: page ready, capturing ${totalFrames} frames`);
        // What the page holds, in one line, before a frame is captured. A film whose opening showed a
        // later scene's drawing over the hook's caption could not be explained from the plan the worker
        // was handed - that plan renders clean here - so the page itself goes on the record: how many
        // scenes are mounted, which are visible before the first capture, and whether any drawing sits
        // outside its own scene. A render that looks wrong can then be read from its own log.
        if (renderDocument.kind === 'scenes' && renderDocument.scenes) {
            const drawn = renderDocument.scenes;
            let wordsOnly: Array<{ index: number; atSec: number; held: string }> = [];
            try {
                const read = (await page.evaluate(() => {
                    const scenes = Array.from(document.querySelectorAll('.scene'));
                    const stray = Array.from(document.querySelectorAll('.brd')).filter((el) => !el.closest('.scene')).length;
                    return {
                        scenes: scenes.length,
                        visible: scenes
                            .map((el, index) => ({
                                index,
                                display: getComputedStyle(el).display,
                                brd: el.querySelectorAll('.brd').length,
                                // A picture is a drawing or a photograph. Type in a band is neither, and a
                                // scene made only of type is the frame a viewer calls empty however
                                // neatly it is set.
                                photo:
                                    Boolean(el.querySelector('img, video, canvas')) ||
                                    Array.from(el.querySelectorAll('*')).some((node) => {
                                        const background = getComputedStyle(node).backgroundImage;
                                        return typeof background === 'string' && background.includes('url(');
                                    }),
                            }))
                            .filter((entry) => entry.display !== 'none'),
                        stray,
                    };
                })) as { scenes: number; visible: Array<{ index: number; brd: number; photo: boolean }>; stray: number };
                const starts: number[] = [0];
                {
                    let elapsed = introSec;
                    for (const scene of motion.scenes.slice(0, -1)) {
                        elapsed += scene.durationSec;
                        starts.push(Number(elapsed.toFixed(3)));
                    }
                }
                wordsOnly = read.visible
                    .filter((entry) => entry.brd === 0 && !entry.photo)
                    .map((entry) => {
                        // What the scene held, not just when it was on screen. The refusal used to name a
                        // time and nothing else, so the one question it raises - which scene, and what
                        // was supposed to be on it - had to be answered by rendering the film again.
                        const scene = planScenes[entry.index] as
                            | { id?: string; components?: Array<{ kind?: string }>; backdrop?: { query?: string } }
                            | undefined;
                        const kinds = (scene?.components ?? []).map((component) => component?.kind).filter(Boolean);
                        const query = String(scene?.backdrop?.query ?? '').trim();
                        const picture = query
                            ? `, and its photograph "${query}" ${gatedBackdrops?.[query] ? 'was in the gated map but did not paint' : 'was dropped by the gate'}`
                            : ', and it has no photograph';
                        return {
                            index: entry.index,
                            atSec: starts[entry.index] ?? 0,
                            held: `${kinds.length ? `drew ${kinds.join('+')}` : 'drew nothing'}${picture}`,
                        };
                    });
                const kinds = (drawn.scenes ?? [])
                    .slice(0, 8)
                    .map((scene, index) => `${index}:${(scene.components ?? []).map((component) => component.kind).join('+') || 'none'}`)
                    .join(' ');
                logger.info(
                    `render job ${jobId}: page holds ${read.scenes} scene(s); visible before capture: ${read.visible
                        .map((entry) => `${entry.index}(${entry.brd} drawings)`)
                        .join(', ') || 'none'}; drawings outside a scene: ${read.stray}; first scenes: ${kinds}`
                );
            } catch (error) {
                logger.warn(`render job ${jobId}: the page could not be read before capture: ${(error as Error).message}`);
            }
            // Enforced, not just logged. A scene that paints only words is the frame he rejects, and the
            // renderer is where that rule belongs: a plan can be talked into a text scene, the page it
            // mounts cannot. Not retryable - the same page produces the same frame.
            // Recorded, not fatal.
            //
            // This threw SCENE_WORDS_ONLY and ended the whole film, and it took out the 26 Dec presses:
            // one scene whose photograph the gate rejected, and a complete render that was otherwise
            // fine was thrown away. A guard that ends a film turns a degraded scene into a dead film,
            // which is the same rule the empty-frame and blank-frame repairs already follow. So the
            // scene is named in the job's own output - what it held, when, and which picture was
            // dropped - and the film ships with that scene as it was drawn. The plan-side repairs still
            // try to give every such scene a drawing before capture; this is what happens when one
            // reaches the frame anyway.
            if (wordsOnly.length) {
                const list = wordsOnly
                    .map((entry) => `scene ${entry.index + 1} at ${entry.atSec.toFixed(2)}s ${entry.held}`)
                    .join('; ');
                const report = wordsOnlyReport(wordsOnly);
                wordsOnlyScenes = report.lines;
                logger.warn(
                    `render job ${jobId}: ${wordsOnly.length} scene(s) paint words and nothing else and are shipped as drawn: ${list}`
                );
            }
        }
        let poster: Buffer | null = null;
        const posterFrame = Math.min(Math.round(job.config.fps * 1.5), Math.floor(totalFrames / 4));
        const ffmpegArgs = [
            '-y',
            '-hide_banner',
            '-loglevel',
            'error',
            '-f',
            'image2pipe',
            '-vcodec',
            'mjpeg',
            '-framerate',
            String(job.config.fps),
            '-i',
            '-',
            ...audioMix.inputs,
            ...(audioMix.filter ? ['-filter_complex', audioMix.filter] : []),
            '-c:v',
            'libx264',
            '-preset',
            'medium',
            '-crf',
            '23',
            '-pix_fmt',
            'yuv420p',
            '-r',
            String(job.config.fps),
            ...audioMix.outputs,
            '-movflags',
            '+faststart',
            outputPath,
        ];

        await runFfmpeg(ffmpegArgs, async (child) => {
            const stdin = child.stdin;
            if (!stdin) throw new Error('FFmpeg stdin is unavailable');
            for (let frame = 0; frame < totalFrames; frame += 1) {
                if (frame % 15 === 0 && (await withFrameTimeout(renderService.isCancelled(jobId), frame))) {
                    throw Object.assign(new Error('Render cancelled'), {
                        code: 'RENDER_CANCELLED',
                        retryable: false,
                    });
                }
                const time = frame / job.config.fps;
                await withFrameTimeout(seek(page, time), frame);
                const gates = boardGates.get(frame);
                if (gates) {
                    for (const gate of gates) {
                        checkBoardFrame(
                            await withFrameTimeout(
                                measureBoardFrame(
                                    page,
                                    { width: job.config.width, height: job.config.height },
                                    gate.target,
                                    gate.expectAbsent
                                ),
                                frame
                            )
                        );
                    }
                }
                const screenshot = await withFrameTimeout(
                    page.screenshot({
                        type: 'jpeg',
                        quality: 92,
                        animations: 'disabled',
                        caret: 'hide',
                    }),
                    frame
                );
                // Frame 0 is usually the fade-in from black: take the poster a moment into the video.
                if (frame === posterFrame || (!poster && frame === totalFrames - 1)) poster = screenshot;
                await writeFrame(stdin, screenshot);

                if (frame % 60 === 0 || frame === totalFrames - 1) {
                    logger.info(
                        `render job ${jobId}: frame ${frame + 1}/${totalFrames} after ${Math.round((Date.now() - startedAt) / 1000)}s`
                    );
                }
                if (frame % 10 === 0 || frame === totalFrames - 1) {
                    await withFrameTimeout(
                        renderService.progress(jobId, {
                            percent: Math.min(95, Math.round(((frame + 1) / totalFrames) * 90) + 1),
                            stage: 'rendering',
                            frame: frame + 1,
                            totalFrames,
                        }),
                        frame
                    );
                }
            }
            stdin.end();
        });

        logger.info(`render job ${jobId}: encode finished, validating`);
        await renderService.progress(jobId, {
            percent: 96,
            stage: 'validating-video',
            frame: totalFrames,
            totalFrames,
        });

        // Boundaries come from the document that was drawn, as the merge's do: a scenes render
        // validates its black-frame boundaries against its own scenes, not the motion composition.
        const sceneBoundarySec: number[] = [];
        if (renderDocument.kind === 'scenes' && renderDocument.scenes) {
            for (const scene of renderDocument.scenes.scenes.slice(0, -1)) {
                if (scene.end > 0 && scene.end < totalSec) sceneBoundarySec.push(scene.end);
            }
        } else {
            let elapsed = introSec;
            for (const scene of motion.scenes.slice(0, -1)) {
                elapsed += scene.durationSec;
                if (elapsed > 0 && elapsed < totalSec) sceneBoundarySec.push(elapsed);
            }
        }
        const validationOptions = {
            expectedWidth: job.config.width,
            expectedHeight: job.config.height,
            expectedFps: job.config.fps,
            expectedDurationSec: totalSec,
            expectAudio: audioLayers.length > 0,
            sceneBoundarySec,
            // What an empty scene draws, so the guard can ask whether a picture is there instead of
            // whether the band varies. A photograph of plain paper is a real frame and used to be
            // refused as a blank one; the ground is the reference that tells the two apart.
            sceneGroundLuma: groundLumaOf(identity?.palette?.background),
            timeoutMs: 60_000,
        };
        const localValidation = await validateRenderedVideo(outputPath, validationOptions).catch(
            async (error: unknown) => {
                // A refusal is only useful if it carries what it refused. The film is deleted with
                // the job's temporary directory, so the frame the gate measured is taken out of the
                // encoded file here and kept, and its URL goes into the refusal itself.
                const blankAt = (error as { frameTimeSec?: number }).frameTimeSec;
                if (typeof blankAt === 'number') {
                    const grabbed = await grabFrame(outputPath, blankAt + 0.95);
                    // A refusal says whether it kept its evidence and, when it did not, why. Silence
                    // here cost a render and told nobody anything on 17 Dec.
                    if (!grabbed.frame) {
                        (error as Error).message += ` The frame it refused could not be taken out of the file: ${grabbed.reason}`;
                    } else {
                        try {
                            const shot = await storageService.uploadPosterBuffer(grabbed.frame, {
                                advertisementId: String(job.advertisementId),
                                jobId,
                            });
                            (error as Error).message += ` The frame it refused: ${shot.secureUrl}`;
                        } catch (uploadError) {
                            (error as Error).message += ` The frame it refused was taken but could not be kept: ${String(
                                uploadError
                            ).slice(0, 200)}`;
                            logger.warn(`render job ${jobId}: the refused frame was not kept: ${String(uploadError)}`);
                        }
                    }
                }
                throw error;
            }
        );
        const videoBuffer = await readFile(outputPath);
        const localHash = createHash('sha256').update(videoBuffer).digest('hex');

        await renderService.progress(jobId, {
            percent: 98,
            stage: 'finalizing',
            frame: totalFrames,
            totalFrames,
        });

        logger.info(`render job ${jobId}: validated locally (${videoBuffer.length} bytes), uploading`);
        let uploadedVideo: { publicId: string } | null = null;
        let uploadedPoster: { publicId: string } | null = null;
        try {
            const video = await storageService.uploadVideoBuffer(videoBuffer, {
                advertisementId: String(job.advertisementId),
                jobId,
                timeoutMs: 180_000,
            });
            uploadedVideo = video;

            // Completion is only allowed after the Cloudinary delivery URL is
            // fetched and re-decoded. A signed upload response is a claim; the
            // returned bytes are the proof.
            const fetched = await storageService.fetchVideoBuffer(video.secureUrl, {
                timeoutMs: 60_000,
                maxBytes: 200 * 1024 * 1024,
            });
            const remoteBuffer = fetched.buffer;
            const remoteHash = createHash('sha256').update(remoteBuffer).digest('hex');
            if (remoteHash !== localHash || fetched.bytes !== videoBuffer.length) {
                throw Object.assign(
                    new Error('Cloudinary did not return the uploaded MP4 bytes'),
                    { code: 'CLOUDINARY_BYTES_MISMATCH', retryable: true }
                );
            }
            const verifiedPath = join(directory, 'verified.mp4');
            await writeFile(verifiedPath, remoteBuffer);
            const verified: ValidatedVideoOutput = await validateRenderedVideo(
                verifiedPath,
                validationOptions
            );
            const localFrameHashes = localValidation.frameSamples
                .map((sample) => sample.sha256)
                .join(',');
            const verifiedFrameHashes = verified.frameSamples
                .map((sample) => sample.sha256)
                .join(',');
            if (
                verified.codec !== localValidation.codec ||
                verified.pixFmt !== localValidation.pixFmt ||
                verified.frameCount !== localValidation.frameCount ||
                verified.durationSec !== localValidation.durationSec ||
                verified.blackDetectSeconds !== localValidation.blackDetectSeconds ||
                verifiedFrameHashes !== localFrameHashes
            ) {
                throw Object.assign(
                    new Error('The verified Cloudinary MP4 differs from the local render'),
                    { code: 'CLOUDINARY_VALIDATION_MISMATCH', retryable: true }
                );
            }

            const posterUpload = poster
                ? await storageService.uploadPosterBuffer(poster, {
                      advertisementId: String(job.advertisementId),
                      jobId,
                  })
                : null;
            uploadedPoster = posterUpload;

            // The card is a still of this video's own topic over one of its own photographs: the
            // thumbnail a project shows before anyone watches it. It is a bonus on top of a render
            // that already produced a valid MP4, so a card that cannot be drawn is logged and the
            // render still completes.
            let cardUpload: Awaited<ReturnType<typeof storageService.uploadBuffer>> | null = null;
            if (renderDocument.kind === 'scenes' && browser) {
                try {
                    const html = cardHtml({
                        plan: renderDocument.scenes as NonNullable<typeof renderDocument.scenes>,
                        backdrops: job.config.backdrops,
                    });
                    if (html) {
                        const cardPage = await browser.newPage({
                            viewport: { width: CARD_WIDTH, height: CARD_HEIGHT },
                            deviceScaleFactor: 1,
                        });
                        try {
                            await cardPage.setContent(html, { waitUntil: 'load', timeout: 30_000 });
                            await cardPage.waitForFunction(
                                () => (window as unknown as { __ready?: boolean }).__ready === true,
                                null,
                                { timeout: 30_000 }
                            );
                            await seek(cardPage, CARD_SEEK_SEC);
                            const cardPng = await cardPage.screenshot({ type: 'png' });
                            cardUpload = await storageService.uploadBuffer(cardPng, {
                                projectId: String(job.advertisementId),
                                category: 'thumbnail',
                                resourceType: 'image',
                                publicId: `ad-${jobId}-thumbnail-card`,
                            });
                        } finally {
                            await cardPage.close().catch(() => undefined);
                        }
                    }
                } catch (error) {
                    logger.warn(
                        `render job ${jobId}: the thumbnail card was not drawn (${
                            (error as Error).message
                        }); the render continues`
                    );
                }
            }

            const completed = await renderService.complete(jobId, {
                mp4Url: video.secureUrl,
                posterUrl: posterUpload?.secureUrl,
                publicId: video.publicId,
                posterPublicId: posterUpload?.publicId,
                thumbnailCardUrl: cardUpload?.secureUrl,
                drawnWith: renderDocument.kind,
                // The gate's decisions travel with the job, so the question "did it run and what did it
                // think" is answered by the job record rather than by a CI log.
                ...(photoGate.length ? { photoGate } : {}),
                ...(wordsOnlyScenes.length ? { wordsOnlyScenes } : {}),
                ...((renderDocument.fallbackReason ?? forcedMotionReason)
                    ? { drawFallbackReason: (renderDocument.fallbackReason ?? forcedMotionReason) as string }
                    : {}),
                sizeBytes: videoBuffer.length,
                durationSec: verified.durationSec,
                width: verified.width,
                height: verified.height,
                fps: verified.fps,
                verification: {
                    verifiedAt: new Date(),
                    source: 'cloudinary',
                    codec: verified.codec,
                    pixFmt: verified.pixFmt,
                    width: verified.width,
                    height: verified.height,
                    fps: verified.fps,
                    durationSec: verified.durationSec,
                    frameCount: verified.frameCount,
                    audioStreams: verified.audioStreams,
                    audioStartDriftSec: verified.audioStartDriftSec,
                    audioDurationDriftSec: verified.audioDurationDriftSec,
                    blackDetectSeconds: verified.blackDetectSeconds,
                    sampledScenes: verified.sampledScenes,
                    localSha256: localHash,
                    remoteSha256: remoteHash,
                    finalUrl: fetched.finalUrl,
                    etag: fetched.etag,
                    contentType: fetched.contentType,
                    frameSamples: verified.frameSamples,
                    remoteBytes: fetched.bytes,
                },
            });
            if (!completed) {
                logger.warn(`render job ${jobId} completed after it was cancelled; output discarded`);
                await storageService.destroy(video.publicId, 'video');
                uploadedVideo = null;
                if (posterUpload) {
                    await storageService.destroy(posterUpload.publicId, 'image');
                    uploadedPoster = null;
                }
            }
        } catch (error) {
            // A failed verification must not leave an unproven MP4 downloadable
            // at the URL we just created.
            if (uploadedVideo) await storageService.destroy(uploadedVideo.publicId, 'video');
            if (uploadedPoster) await storageService.destroy(uploadedPoster.publicId, 'image');
            // The gate's verdicts ride out on the error, because the row that records the failure is
            // written one level up: a failed job that keeps only a code cannot be diagnosed without
            // rendering the film again.
            if (photoGate.length > 0 && error && typeof error === 'object') {
                (error as { photoGate?: string[] }).photoGate = photoGate.slice();
            }
            throw error;
        }
    } finally {
        await browser?.close().catch(() => undefined);
        await rm(directory, { recursive: true, force: true }).catch(() => undefined);
    }
};

/**
 * One claim-and-render.
 *
 * 'failed' is a third outcome on purpose. The job row keeps the error either way, but the caller has to
 * be able to tell a run that rendered from a run whose job died: it used to return a boolean, so a
 * failed job and an empty queue were the same answer, and the Actions run went green over both.
 */
export type WorkerOutcome = 'idle' | 'rendered' | 'failed';

/**
 * A gate job: score the photographs the app resolved, answer per query, draw nothing.
 *
 * The judgement is gateBackdrops, exactly as a render runs it, with the same floor and margin. What is
 * new is only the shape of the answer: the kept map says what survived, and the audit line the gate
 * already writes for each picture says why. A picture that was never scored - the film's own ground, or
 * a model that returned nothing - is reported as skipped rather than kept, because "the gate approved
 * it" and "the gate never looked" are different facts and only one of them is true.
 */
export const runPhotoGateJob = async (job: IAdvertisementRenderJob): Promise<void> => {
    const jobId = String(job._id);
    const images = job.config.backdrops ?? {};
    const queries = Object.keys(images);
    if (queries.length === 0) {
        await renderService.completeGate(jobId, []);
        return;
    }
    const audit: string[] = [];
    // The verdict comes from what the gate did, not from what its log line says: a picture it never
    // scored is skipped even when no line was written for it at all. Reading the prose was a verdict
    // that held only while the wording held, and it called an unscored picture kept.
    const scoredQueries = new Set<string>();
    const relevance = await clipPhotoRelevance({});
    const kept = relevance ? await gateBackdrops(images, relevance, audit, scoredQueries) : images;
    const lineFor = (query: string): string | undefined =>
        audit.find((line) => line.startsWith(`${query} |`) || line.startsWith(`${query} ->`));
    const verdicts = photoGateVerdicts(images, kept, scoredQueries).map((verdict) => {
        const note = lineFor(verdict.query);
        return { ...verdict, ...(note ? { note } : {}) };
    });
    await renderService.completeGate(jobId, verdicts);
    const dropped = verdicts.filter((verdict) => verdict.verdict === 'dropped').length;
    logger.info(
        `photo gate job ${jobId}: ${verdicts.length} picture(s), ${dropped} dropped${relevance ? '' : ' (the model did not load, so nothing was judged)'}`
    );
};

export const runWorkerOnce = async (): Promise<WorkerOutcome> => {
    const job = await renderService.claimNext(WORKER_ID);
    if (!job) return 'idle';
    const jobId = String(job._id);
    // A gate job is answered, not rendered: it has no composition, no frames and no output, so it
    // never reaches the render path.
    if (job.kind === 'gate') {
        try {
            await runPhotoGateJob(job);
            return 'rendered';
        } catch (error) {
            const message = error instanceof Error ? error.message : 'The gate did not answer';
            logger.error(`photo gate job ${jobId} failed`, error);
            await renderService.fail(jobId, { code: 'PHOTO_GATE_FAILED', message, retryable: false }).catch((failError: unknown) => {
                logger.error(`photo gate job ${jobId}: could not record failure`, failError);
            });
            return 'failed';
        }
    }
    try {
        await executeRenderJob(job);
    } catch (error) {
        logger.error(`render job ${jobId} failed`, error);
        const code = (error as { code?: string }).code ?? 'RENDER_FAILED';
        const message = error instanceof Error ? error.message : 'Render failed';
        const retryable = (error as { retryable?: boolean }).retryable ?? true;
        if (code === 'RENDER_CANCELLED' || (await renderService.isCancelled(jobId))) {
            await renderService.markCancelled(jobId).catch((cancelError: unknown) => {
                logger.error(`render job ${jobId}: could not record cancellation`, cancelError);
            });
        } else {
            await renderService.fail(
                jobId,
                { code, message, retryable },
                { photoGate: (error as { photoGate?: string[] }).photoGate }
            ).catch((failError: unknown) => {
                logger.error(`render job ${jobId}: could not record failure`, failError);
            });
            // Recorded first, reported second: the job row is the record and the exit code is the alarm.
            return 'failed';
        }
    }
    return 'rendered';
};

const main = async (): Promise<void> => {
    logger.info(`advertisement render worker ${WORKER_ID} started`);
    let lastSweep = 0;
    for (;;) {
        try {
            if (Date.now() - lastSweep > SWEEP_INTERVAL_MS) {
                lastSweep = Date.now();
                const swept = await renderService.sweepStale();
                if (swept.requeued || swept.failed) {
                    logger.info('advertisement render sweeper', swept);
                }
            }
            const outcome = await runWorkerOnce();
            if (outcome === 'idle') await sleep(POLL_INTERVAL_MS);
        } catch (error) {
            logger.error('advertisement render worker loop error', error);
            await sleep(POLL_INTERVAL_MS);
        }
    }
};

if (require.main === module) {
    void main().catch((error: unknown) => {
        logger.error('advertisement render worker crashed', error);
        process.exitCode = 1;
    });
            }
