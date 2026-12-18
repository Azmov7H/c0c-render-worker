/**
 * A render that ends without a video gives its CPU back, on the runner.
 *
 * The month's render CPU pool is charged before the job row exists. The API releases
 * the estimate when the API ends a job, but the runner ends most jobs: a render that
 * fails or is cancelled here kept its reservation, so capacity was spent on work
 * nobody got. The job row is the latch, so two paths cannot refund the same seconds.
 */
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { AdvertisementRenderJob } from '../src/modules/advertisements/advertisements.model';
import { renderService } from '../src/modules/advertisements/render-queue';
import { runWorkerOnce } from '../src/modules/advertisements/render.worker';

const PLATFORM_ID = new mongoose.Types.ObjectId('000000000000000000000001');
const FEATURE = 'render.cpu_seconds';

const monthOf = (date: Date = new Date()): string =>
    `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;

let mongod: MongoMemoryServer;

beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    await mongoose.connect(mongod.getUri());
});

afterAll(async () => {
    await mongoose.disconnect();
    await mongod.stop();
});

beforeEach(async () => {
    await Promise.all(
        Object.values(mongoose.connection.collections).map((collection) => collection.deleteMany({}))
    );
});

const seedPool = async (used: number, month = monthOf()): Promise<void> => {
    await mongoose.connection.collection('usagecounters').insertOne({
        userId: PLATFORM_ID,
        month,
        feature: FEATURE,
        used,
    });
};

const poolUsed = async (month = monthOf()): Promise<number | undefined> => {
    const row = await mongoose.connection
        .collection('usagecounters')
        .findOne({ userId: PLATFORM_ID, month, feature: FEATURE });
    return row?.used as number | undefined;
};

const insertJob = async (over: Record<string, unknown> = {}): Promise<mongoose.Types.ObjectId> => {
    const inserted = await AdvertisementRenderJob.collection.insertOne({
        userId: new mongoose.Types.ObjectId(),
        projectId: new mongoose.Types.ObjectId(),
        advertisementId: new mongoose.Types.ObjectId(),
        status: 'queued',
        isDeleted: false,
        cancelRequested: false,
        quotaReserved: false,
        attempt: 0,
        maxAttempts: 2,
        heartbeatAt: new Date(),
        progress: { percent: 10, stage: 'rendering', frame: 3, totalFrames: 10 },
        cpuReservedSeconds: 90,
        cpuReservedMonth: monthOf(),
        createdAt: new Date(),
        ...over,
    });
    return inserted.insertedId;
};

const jobAfter = async (id: mongoose.Types.ObjectId) =>
    AdvertisementRenderJob.collection.findOne({ _id: id });

describe('the runner gives a reservation back when a render ends without a video', () => {
    it('a render that fails mid-render releases its seconds once', async () => {
        await seedPool(1000);
        const id = await insertJob();

        const claimed = await renderService.claimNext('test-worker');
        expect(String(claimed?._id)).toBe(String(id));
        expect(claimed?.status).toBe('rendering');

        const failed = await renderService.fail(String(id), { code: 'RENDER_FAILED', message: 'boom' });
        expect(failed?.status).toBe('failed');
        expect(await poolUsed()).toBe(910);
        expect((await jobAfter(id))?.cpuReservedSeconds).toBe(0);

        // The latch: a second terminal call cannot refund the same seconds again.
        await renderService.fail(String(id), { code: 'RENDER_FAILED', message: 'boom' });
        expect(await poolUsed()).toBe(910);
    });

    it('a render cancelled mid-render releases its seconds once', async () => {
        await seedPool(1000);
        const id = await insertJob();
        await renderService.claimNext('test-worker');

        const cancelled = await renderService.markCancelled(String(id));
        expect(cancelled?.status).toBe('cancelled');
        expect(await poolUsed()).toBe(910);
        expect((await jobAfter(id))?.cpuReservedSeconds).toBe(0);

        await renderService.markCancelled(String(id));
        expect(await poolUsed()).toBe(910);
    });

    it('a dead worker whose attempt budget is spent releases its seconds', async () => {
        await seedPool(1000);
        const id = await insertJob({
            status: 'rendering',
            attempt: 2,
            maxAttempts: 2,
            heartbeatAt: new Date(Date.now() - 10 * 60_000),
            cpuReservedSeconds: 45,
        });

        const swept = await renderService.sweepStale();
        expect(swept.failed).toBeGreaterThanOrEqual(1);
        expect((await jobAfter(id))?.status).toBe('failed');
        expect(await poolUsed()).toBe(955);
    });

    it('the release lands in the month the reservation was taken from', async () => {
        const previous = new Date();
        previous.setUTCMonth(previous.getUTCMonth() - 1);
        await seedPool(1000, monthOf(previous));
        await seedPool(500, monthOf());
        const id = await insertJob({ cpuReservedMonth: monthOf(previous) });
        await renderService.claimNext('test-worker');

        await renderService.fail(String(id), { code: 'RENDER_FAILED', message: 'boom' });
        expect(await poolUsed(monthOf(previous))).toBe(910);
        expect(await poolUsed(monthOf())).toBe(500);
    });

    it('the runner itself releases when a claimed job throws before drawing', async () => {
        await seedPool(1000);
        // No advertisement behind the job: executeRenderJob throws ADVERTISEMENT_NOT_FOUND before
        // any browser or frame, which is the shape of a render that fails before it draws.
        const id = await insertJob({ cpuReservedSeconds: 90 });

        const outcome = await runWorkerOnce();
        // A failed job is its own outcome now: the row records it and the run exits non-zero.
        expect(outcome).toBe('failed');

        const job = await jobAfter(id);
        expect(job?.status).toBe('failed');
        expect(job?.error?.code).toBe('ADVERTISEMENT_NOT_FOUND');
        expect(await poolUsed()).toBe(910);
        expect(job?.cpuReservedSeconds).toBe(0);
    });

    it('a job that predates the field, or reserved nothing, leaves the pool alone', async () => {
        await seedPool(1000);
        const id = await insertJob({ cpuReservedSeconds: undefined, cpuReservedMonth: undefined });
        await renderService.claimNext('test-worker');

        const failed = await renderService.fail(String(id), { code: 'RENDER_FAILED', message: 'boom' });
        expect(failed?.status).toBe('failed');
        expect(await poolUsed()).toBe(1000);
    });
});
