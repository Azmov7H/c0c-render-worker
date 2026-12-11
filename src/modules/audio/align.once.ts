/**
 * One-shot alignment drain for the scheduled runner.
 *
 * Claims queued alignment jobs one at a time, measures the narration in the child process, writes the
 * measured words onto the advertisement's analysis and records how it went on the job. Exits when the
 * queue is empty or the time budget is spent, so the workflow can run it before the render drain.
 *
 *   node dist/modules/audio/align.once.js
 *   node dist/modules/audio/align.once.js --peek     # how many are queued, then exit
 */
import { spawn } from 'node:child_process';
import { createWriteStream, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { connectDatabase, disconnectDatabase } from '../../core/database/connection';
import { logger } from '../../shared/utils/logger';
import { AdvertisementProject } from '../advertisements/advertisements.model';
import { AdvertisementAlignmentJob } from '../advertisements/alignment-job.model';
import { AudioSuggestion } from '../audio/audio.model';
import { alignNarrationForRender } from './align-for-render';
import { ALIGNMENT_BUDGET_EXCEEDED, ALIGNMENT_BUDGET_MS, alignmentFitsBudget } from './alignment-cost';

const BUDGET_MS = Number(process.env.ALIGN_ONCE_BUDGET_MS ?? 20 * 60_000);
const CACHE_DIR = process.env.ALIGN_MODEL_CACHE ?? join(tmpdir(), 'align-model-cache');
const WORKER_ID = `${process.env.AD_RENDER_WORKER_ID ?? 'align'}-${process.pid}`;

const peek = async (): Promise<void> => {
    await connectDatabase();
    try {
        console.log(`queued=${await AdvertisementAlignmentJob.countDocuments({ status: 'queued' })}`);
    } finally {
        await disconnectDatabase();
    }
};

/** ffmpeg to the rate and channel count the aligner reads, because the narration is whatever it is. */
const toWav = (input: string, output: string): Promise<void> =>
    new Promise((resolve, reject) => {
        const ffmpeg = spawn('ffmpeg', ['-y', '-i', input, '-ac', '1', '-ar', '16000', '-f', 'wav', output], {
            stdio: ['ignore', 'ignore', 'pipe'],
        });
        const err: Buffer[] = [];
        ffmpeg.stderr.on('data', (chunk: Buffer) => err.push(chunk));
        ffmpeg.on('error', (error) => reject(new Error(`ffmpeg could not start: ${error.message}`)));
        ffmpeg.on('close', (code) => {
            if (code === 0) resolve();
            else reject(new Error(`ffmpeg exited ${code}: ${Buffer.concat(err).toString('utf8').slice(-300)}`));
        });
    });

const download = async (url: string, path: string): Promise<void> => {
    const response = await fetch(url);
    if (!response.ok || !response.body) throw new Error(`the narration could not be downloaded (${response.status})`);
    await pipeline(Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]), createWriteStream(path));
};

const measureOne = async (jobId: string): Promise<boolean> => {
    const job = await AdvertisementAlignmentJob.findOneAndUpdate(
        { _id: jobId, status: 'queued' },
        { $set: { status: 'running', claimedBy: WORKER_ID, claimedAt: new Date(), startedAt: new Date() }, $inc: { attempts: 1 } },
        { new: true }
    ).lean();
    if (!job) return false;
    const directory = mkdtempSync(join(tmpdir(), 'align-job-'));
    const fail = async (code: string, message: string): Promise<void> => {
        await AdvertisementAlignmentJob.updateOne(
            { _id: job._id },
            { $set: { status: 'failed', failure: { code, message }, finishedAt: new Date() } }
        );
        logger.warn(`alignment job ${String(job._id)} failed: ${code} ${message}`);
    };
    try {
        const ad = await AdvertisementProject.findById(job.advertisementId).lean();
        if (!ad) return await fail('ADVERTISEMENT_NOT_FOUND', 'the advertisement no longer exists'), false;
        const audio = await AudioSuggestion.findById(job.audioAssetId).lean();
        const fileUrl = (audio as { fileUrl?: string } | null)?.fileUrl;
        if (!fileUrl) return await fail('NARRATION_MISSING', 'the narration file is gone'), false;
        const analysis = (ad as { audioAnalysis?: { segments?: { text?: string }[]; totalDurationSec?: number } }).audioAnalysis;
        const audioSec = Number(analysis?.totalDurationSec ?? 0);
        if (audioSec > 0 && !alignmentFitsBudget(audioSec)) {
            return await fail(
                ALIGNMENT_BUDGET_EXCEEDED,
                `the narration is ${Math.round(audioSec)}s, past what the aligner can decode inside ${ALIGNMENT_BUDGET_MS / 1000}s`
            ), false;
        }
        const source = join(directory, 'narration');
        const wav = join(directory, 'narration.wav');
        await download(fileUrl, source);
        await toWav(source, wav);
        const aligned = await alignNarrationForRender(
            {
                narrationPath: wav,
                segments: analysis?.segments,
                cacheDir: CACHE_DIR,
                budgetMs: job.budgetMs ?? ALIGNMENT_BUDGET_MS,
                model: (job as { alignModel?: 'medium' | 'small' }).alignModel,
                language: job.language,
                audioSec: audioSec || undefined,
                onProgress: (progress) => {
                    // Written straight onto the job: the panel's bar reads it while a render waits.
                    void AdvertisementAlignmentJob.updateOne({ _id: job._id }, { $set: { progress } }).catch(() => undefined);
                },
            }
        );
        if (!aligned) return await fail('ALIGNMENT_EMPTY', 'the aligner returned no measured words'), false;
        await AdvertisementProject.updateOne(
            { _id: ad._id },
            {
                $set: {
                    'audioAnalysis.wordTimings': aligned.wordTimings,
                    'audioAnalysis.wordTimingSource': 'measured-alignment',
                    'audioAnalysis.alignment': {
                        model: aligned.provenance.alignmentModel,
                        fallbackReason: aligned.provenance.alignmentModelReason,
                        coverage: aligned.coverage,
                        calibrationMs: aligned.calibrationMs || undefined,
                        calibrationId: aligned.calibrationId,
                        measuredAt: new Date().toISOString(),
                    },
                    renderStale: true,
                },
            }
        );
        await AdvertisementAlignmentJob.updateOne(
            { _id: job._id },
            {
                $set: {
                    status: 'done',
                    coverage: aligned.coverage,
                    calibrationMs: aligned.calibrationMs,
                    calibrationId: aligned.calibrationId,
                    finishedAt: new Date(),
                },
            }
        );
        logger.info(
            `alignment job ${String(job._id)}: ${aligned.wordTimings.length} words at coverage ${aligned.coverage} on ${aligned.provenance.alignmentModel}`
        );
        return true;
    } catch (error) {
        const code = (error as { code?: string }).code ?? 'ALIGNMENT_FAILED';
        return await fail(code, error instanceof Error ? error.message : String(error)), false;
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
};

const drain = async (): Promise<void> => {
    await connectDatabase();
    const startedAt = Date.now();
    try {
        for (;;) {
            if (Date.now() - startedAt > BUDGET_MS) {
                logger.warn('alignment drain: budget spent, leaving the rest for the next run');
                return;
            }
            const next = await AdvertisementAlignmentJob.findOne({ status: 'queued' }).sort({ createdAt: 1 }).select('_id').lean();
            if (!next) return;
            const worked = await measureOne(String(next._id));
            if (!worked) continue;
        }
    } finally {
        await disconnectDatabase();
    }
};

const main = async (): Promise<void> => {
    if (process.argv.includes('--peek')) return peek();
    return drain();
};

void main().catch((error: unknown) => {
    logger.error(`alignment drain stopped: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
});
