/**
 * Merge-queue hook: completing the last chunk of a group queues exactly one merge job;
 * completing an earlier chunk queues nothing. No rendering involved.
 */
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest';

vi.mock('../src/shared/services/storage.service', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../src/shared/services/storage.service')>();
    return { ...actual, storageConfigured: () => true };
});

import {
    AdvertisementProject,
    AdvertisementRenderJob,
} from '../src/modules/advertisements/advertisements.model';
import { compositionHash } from '../src/modules/advertisements/composition-hash';
import {
    MOTION_SCHEMA_VERSION,
    PRESET_LIBRARY_VERSION,
    PROMPT_VERSION,
    type MotionProject,
} from '../src/modules/advertisements/motion.schema';
import { renderService } from '../src/modules/advertisements/render-queue';

const motion: MotionProject = {
    schemaVersion: MOTION_SCHEMA_VERSION,
    presetLibraryVersion: PRESET_LIBRARY_VERSION,
    promptVersion: PROMPT_VERSION,
    seed: 'merge-queue',
    contentLanguage: 'en',
    direction: 'ltr',
    scenes: [
        {
            sceneId: 's1',
            sourceSectionId: 's1',
            intent: 's1',
            durationSec: 1,
            language: 'en',
            direction: 'ltr',
            layers: [
                {
                    id: 'bg',
                    type: 'background',
                    z: 0,
                    position: { x: 0, y: 0, width: 100, height: 100 },
                    style: { background: '#0B0D14' },
                    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
                    entrance: 'fade',
                    exit: 'fade',
                    emphasis: 'none',
                    keyframes: [],
                },
            ],
            transitionIn: { type: 'cut', durationSec: 0 },
            transitionOut: { type: 'cut', durationSec: 0 },
        },
    ],
    totalDurationSec: 1,
    generatedBy: 'fallback',
};

const verifiedOutput = () => ({
    mp4Url: 'https://res.cloudinary.com/demo/video/upload/ad-chunk.mp4',
    sizeBytes: 100_000,
    durationSec: 1,
    width: 1280,
    height: 720,
    fps: 30,
    verification: {
        verifiedAt: new Date(),
        source: 'cloudinary' as const,
        codec: 'h264',
        pixFmt: 'yuv420p',
        width: 1280,
        height: 720,
        fps: 30,
        durationSec: 1,
        frameCount: 30,
        audioStreams: 0,
        localSha256: 'a'.repeat(64),
        remoteSha256: 'a'.repeat(64),
        finalUrl: 'https://res.cloudinary.com/demo/video/upload/ad-chunk.mp4',
        sampledScenes: 1,
        frameSamples: [{ timeSec: 0.5, sha256: 'b'.repeat(64) }],
        remoteBytes: 100_000,
    },
});

let mongod: MongoMemoryServer;

beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    await mongoose.connect(mongod.getUri());
}, 120_000);

afterAll(async () => {
    await mongoose.disconnect();
    await mongod.stop();
});

describe('merge job queueing', () => {
    it('queues the merge job only when the last chunk completes, exactly once', async () => {
        const userId = new mongoose.Types.ObjectId();
        const projectId = new mongoose.Types.ObjectId();
        const ad = await AdvertisementProject.create({
            userId,
            projectId,
            contentLanguage: 'en',
            direction: 'ltr',
            languageConfirmed: true,
            languageSource: 'content-detected',
            languageConfidence: 1,
            voiceSource: 'none',
            motionProject: motion,
            motionVersion: 1,
            compositionHash: compositionHash(motion),
            status: 'rendering',
            renderStale: true,
            aspectRatio: '16:9',
        });
        const groupId = 'group-x';
        const configFor = (index: number) => ({
            resolution: '720p' as const,
            fps: 30 as const,
            aspectRatio: '16:9' as const,
            width: 1280,
            height: 720,
            compositionHash: compositionHash(motion),
            watermark: true,
            chunk: { index, count: 2, groupId },
        });
        const baseJob = {
            advertisementId: ad._id,
            projectId,
            userId,
            status: 'rendering' as const,
            attempt: 1,
            maxAttempts: 2,
            heartbeatAt: new Date(),
            progress: { percent: 50, stage: 'rendering', frame: 15, totalFrames: 30 },
            cancelRequested: false,
            quotaReserved: false,
            creditsReserved: 0,
        };
        const chunk0 = await AdvertisementRenderJob.create({ ...baseJob, config: configFor(0) });
        const chunk1 = await AdvertisementRenderJob.create({ ...baseJob, config: configFor(1) });

        await renderService.complete(String(chunk0._id), verifiedOutput());
        expect(
            await AdvertisementRenderJob.countDocuments({ 'config.chunk.groupId': groupId, 'config.chunk.merge': true })
        ).toBe(0);

        await renderService.complete(String(chunk1._id), verifiedOutput());
        const merges = await AdvertisementRenderJob.find({ 'config.chunk.groupId': groupId, 'config.chunk.merge': true }).lean();
        expect(merges).toHaveLength(1);
        expect(merges[0]?.status).toBe('queued');
        expect(merges[0]?.config.chunk).toMatchObject({ index: 2, count: 2, groupId, merge: true });
        expect(merges[0]?.config.compositionHash).toBe(compositionHash(motion));
        expect(merges[0]?.quotaReserved).toBe(false);

        // A duplicate completion path (e.g. race) must not queue a second merge.
        await renderService.complete(String(chunk1._id), verifiedOutput()).catch(() => undefined);
        expect(
            await AdvertisementRenderJob.countDocuments({ 'config.chunk.groupId': groupId, 'config.chunk.merge': true })
        ).toBe(1);

        const updatedAd = await AdvertisementProject.findById(ad._id).lean();
        expect(updatedAd?.status).toBe('rendering');
    }, 60_000);
});
