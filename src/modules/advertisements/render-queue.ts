import mongoose from 'mongoose';

import { UnprocessableEntityError } from '../../core/errors';
import { isCloudinaryAssetUrl } from '../../shared/services/storage.service';
import { logger } from '../../shared/utils/logger';
import { refundRenderQuota, releasePlatformRenderCpu } from '../billing/refund';
import {
    AUDIO_DRIFT_TOLERANCE_SECONDS,
    DEFAULT_AD_VIDEO_STYLE,
    RENDER_HEARTBEAT_STALE_MS,
} from './advertisements.constants';
import { AdvertisementProject, AdvertisementRenderJob } from './advertisements.model';
import { compositionHash } from './composition-hash';
import type { IAdvertisementRenderJob } from './advertisements.model';
import { advertisementsRepository } from './advertisements.repository';

const asId = (value: unknown): string => {
    if (value instanceof mongoose.Types.ObjectId) return value.toHexString();
    return typeof value === 'string' ? value : '';
};

const activeStatuses = ['queued', 'rendering', 'processing-audio', 'finalizing'] as const;

type RenderOutput = NonNullable<IAdvertisementRenderJob['output']>;

const positive = (value: unknown): value is number =>
    typeof value === 'number' && Number.isFinite(value) && value > 0;

const nonNegative = (value: unknown): value is number =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0;

const sha256Hex = (value: unknown): value is string =>
    typeof value === 'string' && /^[a-f\d]{64}$/i.test(value);

/**
 * A5 — completion is a verification gate, not a write. An old or hostile
 * caller cannot mark a job complete with a bare URL: the output must carry
 * the measurements taken from the bytes re-fetched from Cloudinary.
 */
const assertVerifiedOutput = (output: RenderOutput): void => {
    const reject = (code: string, message: string): never => {
        throw new UnprocessableEntityError(message, code);
    };

    if (!isCloudinaryAssetUrl(output.mp4Url)) {
        reject('RENDER_OUTPUT_URL_INVALID', 'The render URL is not an allowlisted Cloudinary delivery URL');
    }

    const verification = output.verification;
    if (
        !verification ||
        verification.source !== 'cloudinary' ||
        !(verification.verifiedAt instanceof Date) ||
        Number.isNaN(verification.verifiedAt.getTime())
    ) {
        reject('RENDER_OUTPUT_UNVERIFIED', 'The render has no Cloudinary verification metadata');
    }
    if (verification.codec !== 'h264' || !['yuv420p', 'yuvj420p'].includes(String(verification.pixFmt))) {
        reject('RENDER_OUTPUT_FORMAT_UNVERIFIED', 'The verified output is not h264/yuv420p');
    }
    if (
        !positive(verification.width) ||
        !positive(verification.height) ||
        !positive(verification.fps) ||
        !positive(verification.durationSec) ||
        !positive(verification.frameCount) ||
        !positive(verification.remoteBytes) ||
        !nonNegative(verification.audioStreams) ||
        !positive(verification.sampledScenes) ||
        !sha256Hex(verification.localSha256) ||
        !sha256Hex(verification.remoteSha256) ||
        verification.localSha256 !== verification.remoteSha256 ||
        typeof verification.finalUrl !== 'string' ||
        !isCloudinaryAssetUrl(verification.finalUrl) ||
        (verification.etag !== undefined && typeof verification.etag !== 'string') ||
        (verification.contentType !== undefined && typeof verification.contentType !== 'string') ||
        !Array.isArray(verification.frameSamples) ||
        verification.frameSamples.length !== verification.sampledScenes ||
        verification.frameSamples.length === 0 ||
        verification.frameSamples.some(
            (sample) =>
                !sample ||
                !nonNegative(sample.timeSec) ||
                !sha256Hex(sample.sha256)
        )
    ) {
        reject('RENDER_OUTPUT_METADATA_INVALID', 'The verified output is missing required measurements');
    }
    if (verification.audioStreams > 0) {
        if (
            !nonNegative(verification.audioStartDriftSec) ||
            !nonNegative(verification.audioDurationDriftSec) ||
            verification.audioStartDriftSec > AUDIO_DRIFT_TOLERANCE_SECONDS ||
            verification.audioDurationDriftSec > AUDIO_DRIFT_TOLERANCE_SECONDS
        ) {
            reject('RENDER_OUTPUT_AUDIO_UNVERIFIED', 'Audio timing was not verified within tolerance');
        }
    }
    if (
        !positive(output.durationSec) ||
        !positive(output.width) ||
        !positive(output.height) ||
        !positive(output.fps) ||
        output.width !== verification.width ||
        output.height !== verification.height ||
        output.fps !== verification.fps ||
        output.durationSec !== verification.durationSec
    ) {
        reject('RENDER_OUTPUT_MISMATCH', 'The saved output does not match its verification metadata');
    }
    if (!positive(output.sizeBytes) || output.sizeBytes !== verification.remoteBytes) {
        reject('RENDER_OUTPUT_BYTES_MISMATCH', 'The uploaded bytes do not match the verified Cloudinary bytes');
    }
};

/**
 * Releases the one ads.render unit a job reserved. The job row is the
 * single-shot latch (`quotaReserved`), so a unit is refunded at most once.
 */
const refundJobQuota = async (
    job: IAdvertisementRenderJob
): Promise<IAdvertisementRenderJob | null> => {
    const claimed = await AdvertisementRenderJob.findOneAndUpdate(
        { _id: job._id, quotaReserved: true },
        { $set: { quotaReserved: false } },
        { new: true }
    ).lean<IAdvertisementRenderJob>();
    if (!claimed) return null;
    await refundRenderQuota(asId(claimed.userId));
    logger.info(`advertisement render ${asId(claimed._id)} released one ads.render quota unit`);
    return claimed;
};

/** The worker seam: claim a job, report progress, finish it. */
/**
 * When the last chunk of a group completes, queue the merge job. Created here, not at render
 * request time, so it never waits on chunks while burning retry attempts. The idempotency key
 * makes concurrent last-chunk completions create exactly one merge job.
 */
const queueMergeJobWhenChunksComplete = async (job: IAdvertisementRenderJob): Promise<void> => {
    const chunk = job.config.chunk as { index: number; count: number; groupId: string };
    const groupJobs = await AdvertisementRenderJob.find({
        advertisementId: job.advertisementId,
        isDeleted: false,
        'config.chunk.groupId': chunk.groupId,
    }).lean();
    const chunks = groupJobs.filter((candidate) => !candidate.config.chunk?.merge);
    if (chunks.length < chunk.count || !chunks.every((candidate) => candidate.status === 'completed')) return;
    if (groupJobs.some((candidate) => candidate.config.chunk?.merge)) return;
    const ad = await AdvertisementProject.findById(job.advertisementId).lean();
    if (!ad) return;
    // The merge job is checked against the same digest as the chunks it joins, so it has to be hashed
    // with the style the render was queued for, not with the images default.
    const videoStyle = job.config.videoStyle ?? DEFAULT_AD_VIDEO_STYLE;
    try {
        const mergeJob = await AdvertisementRenderJob.create({
            advertisementId: job.advertisementId,
            projectId: job.projectId,
            userId: job.userId,
            status: 'queued',
            config: {
                ...job.config,
                videoStyle,
                compositionHash: compositionHash(
                    ad.motionProject as Parameters<typeof compositionHash>[0],
                    videoStyle
                ),
                chunk: { index: chunk.count, count: chunk.count, groupId: chunk.groupId, merge: true },
            },
            idempotencyKey: `merge-${chunk.groupId}`,
            attempt: 0,
            maxAttempts: job.maxAttempts,
            progress: { percent: 0, stage: 'queued', frame: 0, totalFrames: 0 },
            cancelRequested: false,
            quotaReserved: false,
            creditsReserved: 0,
        });
        logger.info(`chunk group ${chunk.groupId} complete; queued merge job ${mergeJob._id}`);
    } catch (error) {
        // A concurrent completion already queued it (duplicate idempotency key): fine.
        if ((error as { code?: number }).code !== 11000) throw error;
    }
};

/**
 * Give a job's render CPU reservation back to the month's shared pool.
 *
 * The API reserves the estimate before a job row exists and releases it when the API
 * ends a job, but the runner ends most jobs: a render that failed or was cancelled
 * here kept its reservation, so capacity was spent on work nobody got. The job row is
 * the latch (cpuReservedSeconds zeroed once), so two paths cannot refund the same
 * seconds, and a job that predates the field releases nothing.
 */
const releaseJobCpu = async (
    job: Pick<IAdvertisementRenderJob, '_id' | 'cpuReservedSeconds' | 'cpuReservedMonth'>
): Promise<number> => {
    const seconds = Number(job.cpuReservedSeconds ?? 0);
    if (!Number.isFinite(seconds) || seconds <= 0) return 0;
    const claimed = await AdvertisementRenderJob.findOneAndUpdate(
        { _id: job._id, cpuReservedSeconds: { $gt: 0 } },
        { $set: { cpuReservedSeconds: 0 } },
        { new: true }
    ).lean<IAdvertisementRenderJob>();
    if (!claimed) return 0;
    const month =
        job.cpuReservedMonth ??
        `${new Date().getUTCFullYear()}-${String(new Date().getUTCMonth() + 1).padStart(2, '0')}`;
    await releasePlatformRenderCpu(seconds, month);
    logger.info(`advertisement render ${asId(job._id)} released ${seconds}s of render CPU`);
    return seconds;
};

/**
 * The fields that end a render job in failure.
 *
 * A failed job is finished, and it has to say so. It carried `failedAt` alone, so anything reading a
 * job's end from `completedAt` - the panel that decides whether a generation is still running, for
 * one - saw a job that never closed and refused every later press with "a generation is running for
 * this video" while the queue held nothing at all. Cancellation already wrote both clocks.
 */
export const failurePatch = (now: Date) => ({
    status: 'failed' as const,
    failedAt: now,
    completedAt: now,
    'progress.stage': 'failed' as const,
});

export const renderService = {
    claimNext: async (workerId: string): Promise<IAdvertisementRenderJob | null> =>
        advertisementsRepository.claimNextJob(workerId),

    progress: async (
        jobId: string,
        progress: { percent: number; stage: string; frame: number; totalFrames: number }
    ): Promise<void> => {
        await AdvertisementRenderJob.updateOne(
            { _id: jobId, status: { $in: activeStatuses }, isDeleted: false },
            {
                $set: {
                    heartbeatAt: new Date(),
                    'progress.percent': Math.max(0, Math.min(100, progress.percent)),
                    'progress.stage': progress.stage,
                    'progress.frame': Math.max(0, progress.frame),
                    'progress.totalFrames': Math.max(0, progress.totalFrames),
                },
            }
        );
    },

    isCancelled: async (jobId: string): Promise<boolean> => {
        const job = await AdvertisementRenderJob.findOne({
            _id: jobId,
            isDeleted: false,
        })
            .select('cancelRequested')
            .lean<{ cancelRequested?: boolean }>();
        return Boolean(job?.cancelRequested);
    },

    /**
     * A gate job's answer. No output, no verification: a gate job draws nothing, and its result is one
     * verdict per query, which the app reads back to cache on the advertisement.
     */
    completeGate: async (
        jobId: string,
        verdicts: Array<{ query: string; url?: string; verdict: 'kept' | 'dropped' | 'skipped'; note?: string }>
    ): Promise<void> => {
        await AdvertisementRenderJob.updateOne(
            { _id: jobId, isDeleted: false },
            {
                $set: {
                    status: 'completed',
                    completedAt: new Date(),
                    heartbeatAt: new Date(),
                    'progress.percent': 100,
                    'progress.stage': 'completed',
                    photoVerdicts: verdicts,
                },
            }
        );
    },

    complete: async (
        jobId: string,
        output: RenderOutput
    ): Promise<IAdvertisementRenderJob | null> => {
        assertVerifiedOutput(output);
        // Dot paths let Mongoose validate each required verification leaf while
        // still writing one atomic completion update.
        const outputSet: Record<string, unknown> = {
            'output.mp4Url': output.mp4Url,
            'output.sizeBytes': output.sizeBytes,
            'output.durationSec': output.durationSec,
            'output.width': output.width,
            'output.height': output.height,
            'output.fps': output.fps,
            'output.verification.verifiedAt': output.verification.verifiedAt,
            'output.verification.source': output.verification.source,
            'output.verification.codec': output.verification.codec,
            'output.verification.pixFmt': output.verification.pixFmt,
            'output.verification.width': output.verification.width,
            'output.verification.height': output.verification.height,
            'output.verification.fps': output.verification.fps,
            'output.verification.durationSec': output.verification.durationSec,
            'output.verification.frameCount': output.verification.frameCount,
            'output.verification.audioStreams': output.verification.audioStreams,
            'output.verification.audioStartDriftSec': output.verification.audioStartDriftSec,
            'output.verification.audioDurationDriftSec': output.verification.audioDurationDriftSec,
            'output.verification.blackDetectSeconds': output.verification.blackDetectSeconds,
            'output.verification.sampledScenes': output.verification.sampledScenes,
            'output.verification.localSha256': output.verification.localSha256,
            'output.verification.remoteSha256': output.verification.remoteSha256,
            'output.verification.finalUrl': output.verification.finalUrl,
            'output.verification.frameSamples': output.verification.frameSamples,
            'output.verification.remoteBytes': output.verification.remoteBytes,
        };
        for (const key of ['etag', 'contentType'] as const) {
            if (output.verification[key] !== undefined) {
                outputSet[`output.verification.${key}`] = output.verification[key];
            }
        }
        // photoGate belongs in this list for the same reason drawnWith does: this is the worker's own
        // completion, and a field the worker sends but this list does not name is dropped on the floor.
        for (const key of ['posterUrl', 'publicId', 'posterPublicId', 'thumbnailCardUrl', 'drawnWith', 'drawFallbackReason', 'photoGate'] as const) {
            if (output[key] !== undefined) outputSet[`output.${key}`] = output[key];
        }
        const job = await AdvertisementRenderJob.findOneAndUpdate(
            {
                _id: jobId,
                status: { $in: ['rendering', 'processing-audio', 'finalizing'] },
                isDeleted: false,
            },
            {
                $set: {
                    ...outputSet,
                    status: 'completed',
                    completedAt: new Date(),
                    heartbeatAt: new Date(),
                    'progress.percent': 100,
                    'progress.stage': 'completed',
                },
            },
            { new: true }
        ).lean<IAdvertisementRenderJob>();
        if (!job) return null;

        // A chunk job finishing does not finish the advertisement: the merge job does, once the
        // chunks are joined. Chunk outputs stay on their job records for the merge to find.
        if (job.config.chunk && !job.config.chunk.merge) {
            await queueMergeJobWhenChunksComplete(job);
            return job;
        }

        await AdvertisementProject.updateOne(
            { _id: job.advertisementId, isDeleted: false },
            {
                $set: {
                    status: 'completed',
                    mp4Url: output.mp4Url,
                    ...(output.posterUrl ? { posterUrl: output.posterUrl } : {}),
                    lastRenderedAt: new Date(),
                    latestRenderJobId: job._id,
                    renderStale: false,
                    // What actually drew this file, so the ad and the panel can say it.
                    ...(output.drawnWith ? { drawnWith: output.drawnWith } : {}),
                    ...(output.drawFallbackReason ? { drawFallbackReason: output.drawFallbackReason } : {}),
                },
            }
        );
        return job;
    },

    fail: async (
        jobId: string,
        error: { code: string; message: string; retryable?: boolean },
        /**
         * What the worker knew when it gave up. A failed job that keeps nothing but a code and a
         * message cannot be diagnosed from the record: the photograph gate's own verdicts - which
         * picture it dropped and which scene it drew instead - lived in a CI log that is gone by the
         * next morning, and the only way to see them again was to render the film a second time.
         */
        diagnostics?: { photoGate?: string[] }
    ): Promise<IAdvertisementRenderJob | null> => {
        const job = await AdvertisementRenderJob.findOneAndUpdate(
            {
                _id: jobId,
                status: { $in: activeStatuses },
                isDeleted: false,
            },
            {
                $set: {
                    ...failurePatch(new Date()),
                    ...(diagnostics?.photoGate?.length
                        ? { 'output.photoGate': diagnostics.photoGate.slice(0, 60) }
                        : {}),
                    error: {
                        code: error.code,
                        message: error.message.slice(0, 500),
                        retryable: error.retryable ?? true,
                    },
                    heartbeatAt: new Date(),
                },
            },
            { new: true }
        ).lean<IAdvertisementRenderJob>();
        if (!job) return null;

        await refundJobQuota(job).catch((refundError: unknown) => {
            logger.error('render failure quota refund failed', refundError);
        });
        await releaseJobCpu(job).catch((releaseError: unknown) => {
            logger.error('render failure CPU release failed', releaseError);
        });
        await AdvertisementProject.updateOne(
            { _id: job.advertisementId, isDeleted: false },
            { $set: { status: 'failed', renderStale: true } }
        );
        return job;
    },

    markCancelled: async (jobId: string): Promise<IAdvertisementRenderJob | null> => {
        const job = await AdvertisementRenderJob.findOneAndUpdate(
            {
                _id: jobId,
                status: { $in: activeStatuses },
                isDeleted: false,
            },
            {
                $set: {
                    status: 'cancelled',
                    cancelledAt: new Date(),
                    completedAt: new Date(),
                    heartbeatAt: new Date(),
                    'progress.stage': 'cancelled',
                },
            },
            { new: true }
        ).lean<IAdvertisementRenderJob>();
        if (!job) return null;

        await refundJobQuota(job).catch((refundError: unknown) => {
            logger.error('render cancellation quota refund failed', refundError);
        });
        await releaseJobCpu(job).catch((releaseError: unknown) => {
            logger.error('render cancellation CPU release failed', releaseError);
        });
        await AdvertisementProject.updateOne(
            { _id: job.advertisementId, isDeleted: false },
            { $set: { status: 'ready', renderStale: true } }
        );
        return job;
    },

    /**
     * Heartbeat sweeper. A crashed worker leaves a job in an active state
     * forever; this returns it to the queue once, then fails it when the
     * attempt budget is spent. The claim is atomic, so a live worker cannot
     * have its job stolen.
     */
    sweepStale: async (): Promise<{ requeued: number; failed: number }> => {
        const cutoff = new Date(Date.now() - RENDER_HEARTBEAT_STALE_MS);
        const stale = await AdvertisementRenderJob.find({
            status: { $in: activeStatuses },
            heartbeatAt: { $lt: cutoff },
            isDeleted: false,
            cancelRequested: false,
        }).lean<IAdvertisementRenderJob[]>();

        let requeued = 0;
        let failed = 0;
        for (const job of stale) {
            if (Number(job.attempt) >= Number(job.maxAttempts)) {
                const outcome = await renderService.fail(asId(job._id), {
                    code: 'WORKER_TIMEOUT',
                    message: 'The render worker stopped heartbeating and the attempt budget is exhausted.',
                    retryable: true,
                });
                if (outcome) failed += 1;
                continue;
            }
            const result = await AdvertisementRenderJob.updateOne(
                { _id: job._id, status: job.status, isDeleted: false },
                {
                    $set: {
                        status: 'queued',
                        workerId: null,
                        heartbeatAt: null,
                        'progress.stage': 'queued',
                    },
                }
            );
            if (result.modifiedCount > 0) requeued += 1;
        }
        return { requeued, failed };
    },
};
