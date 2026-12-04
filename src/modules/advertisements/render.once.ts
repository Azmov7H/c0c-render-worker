/**
 * One-shot render entry for scheduled runners (GitHub Actions).
 *
 * Sweeps stale jobs, then claims and renders queued jobs one at a time until
 * the queue is empty or the time budget is spent, then exits. The long-lived
 * loop in render.worker.ts is unchanged.
 *
 *   node --import tsx src/modules/advertisements/render.once.ts
 */
import { connectDatabase, disconnectDatabase } from '../../core/database/connection';
import { logger } from '../../shared/utils/logger';
import { AdvertisementRenderJob } from './advertisements.model';
import { renderService } from './render-queue';
import { runWorkerOnce } from './render.worker';

const BUDGET_MS = Number(process.env.AD_RENDER_ONCE_BUDGET_MS ?? 25 * 60_000);

/**
 * `--peek`: print how many jobs are waiting (or may need a sweep), then exit.
 * `--peek-queued`: print only jobs nobody has claimed yet. The workflow uses it
 * to decide whether to start another run: a job that is merely mid-flight is
 * already being worked on, and counting it would spawn runs forever.
 */
const peek = async (): Promise<void> => {
    await connectDatabase();
    try {
        const pending = await AdvertisementRenderJob.countDocuments({
            status: { $in: ['queued', 'rendering', 'processing-audio', 'finalizing'] },
            isDeleted: false,
            cancelRequested: false,
        });
        console.log(`pending=${pending}`);
    } finally {
        await disconnectDatabase();
    }
};

const peekQueued = async (): Promise<void> => {
    await connectDatabase();
    try {
        const queued = await AdvertisementRenderJob.countDocuments({
            status: 'queued',
            isDeleted: false,
            cancelRequested: false,
        });
        console.log(`queued=${queued}`);
    } finally {
        await disconnectDatabase();
    }
};

const run = async (): Promise<void> => {
    await connectDatabase();
    const startedAt = Date.now();
    try {
        const swept = await renderService.sweepStale();
        if (swept.requeued || swept.failed) logger.info('advertisement render sweeper', swept);
        let rendered = 0;
        while (Date.now() - startedAt < BUDGET_MS) {
            const worked = await runWorkerOnce();
            if (!worked) break;
            rendered += 1;
        }
        logger.info(`render once: processed ${rendered} job(s)`);
    } finally {
        await disconnectDatabase();
    }
};

const entry = process.argv.includes('--peek')
    ? peek
    : process.argv.includes('--peek-queued')
      ? peekQueued
      : run;

void entry().then(
    () => process.exit(0),
    (error: unknown) => {
        logger.error('render once crashed', error);
        process.exit(1);
    }
);
