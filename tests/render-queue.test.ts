import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AdvertisementRenderJob } from '../src/modules/advertisements/advertisements.model';
import { renderService } from '../src/modules/advertisements/render-queue';

let mongod: MongoMemoryServer;

beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    await mongoose.connect(mongod.getUri());
});

afterAll(async () => {
    await mongoose.disconnect();
    await mongod.stop();
});

describe('render queue', () => {
    it('claims a queued job, fails it, and releases the quota unit exactly once', async () => {
        const userId = new mongoose.Types.ObjectId();
        const month = `${new Date().getUTCFullYear()}-${String(new Date().getUTCMonth() + 1).padStart(2, '0')}`;
        await mongoose.connection.collection('users').insertOne({ _id: userId, plan: 'starter' });
        await mongoose.connection.collection('usagecounters').insertOne({
            userId,
            month,
            feature: 'ads.render',
            used: 1,
        });
        const job = await AdvertisementRenderJob.collection.insertOne({
            userId,
            projectId: new mongoose.Types.ObjectId(),
            advertisementId: new mongoose.Types.ObjectId(),
            status: 'queued',
            isDeleted: false,
            cancelRequested: false,
            quotaReserved: true,
            attempt: 0,
            maxAttempts: 2,
            createdAt: new Date(),
        });

        const claimed = await renderService.claimNext('test-worker');
        expect(String(claimed?._id)).toBe(String(job.insertedId));
        expect(claimed?.status).toBe('rendering');

        const failed = await renderService.fail(String(job.insertedId), { code: 'X', message: 'boom' });
        expect(failed?.status).toBe('failed');
        // a second terminal call must not refund again
        await renderService.fail(String(job.insertedId), { code: 'X', message: 'boom' });

        const counter = await mongoose.connection.collection('usagecounters').findOne({ userId });
        expect(counter?.used).toBe(0);
    });

    it('requeues a stale job, then fails it once attempts are spent', async () => {
        const base = {
            userId: new mongoose.Types.ObjectId(),
            projectId: new mongoose.Types.ObjectId(),
            advertisementId: new mongoose.Types.ObjectId(),
            status: 'rendering',
            isDeleted: false,
            cancelRequested: false,
            quotaReserved: false,
            heartbeatAt: new Date(Date.now() - 10 * 60_000),
            createdAt: new Date(),
        };
        const a = await AdvertisementRenderJob.collection.insertOne({ ...base, attempt: 1, maxAttempts: 2 });
        const b = await AdvertisementRenderJob.collection.insertOne({ ...base, attempt: 2, maxAttempts: 2 });
        const result = await renderService.sweepStale();
        expect(result.requeued).toBeGreaterThanOrEqual(1);
        expect(result.failed).toBeGreaterThanOrEqual(1);
        expect((await AdvertisementRenderJob.collection.findOne({ _id: a.insertedId }))?.status).toBe('queued');
        expect((await AdvertisementRenderJob.collection.findOne({ _id: b.insertedId }))?.status).toBe('failed');
    });
});
