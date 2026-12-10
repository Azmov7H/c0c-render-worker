/**
 * Chunk-job contract: a chunk job renders its own motion slice, carries no audio and no
 * captions, shows the branded intro only on the first chunk, and completing it does NOT
 * complete the parent advertisement (the merge job does).
 */
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest';

const uploads = vi.hoisted(() => ({
    video: vi.fn(),
    poster: vi.fn(),
    destroy: vi.fn(),
    fetchVideo: vi.fn(),
}));

vi.mock('../src/shared/services/storage.service', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../src/shared/services/storage.service')>();
    return {
        ...actual,
        storageConfigured: () => true,
        storageService: {
            ...actual.storageService,
            uploadVideoBuffer: uploads.video,
            uploadPosterBuffer: uploads.poster,
            fetchVideoBuffer: uploads.fetchVideo,
            destroy: uploads.destroy,
        },
    };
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
import { Project } from '../src/modules/projects/projects.model';
import { executeRenderJob } from '../src/modules/advertisements/render.worker';

const motion: MotionProject = {
    schemaVersion: MOTION_SCHEMA_VERSION,
    presetLibraryVersion: PRESET_LIBRARY_VERSION,
    promptVersion: PROMPT_VERSION,
    seed: 'chunk-contract',
    contentLanguage: 'en',
    direction: 'ltr',
    scenes: [
        {
            sceneId: 'scene-1',
            sourceSectionId: 'scene-1',
            intent: 'chunk contract fixture',
            durationSec: 3,
            language: 'en',
            direction: 'ltr',
            layers: [
                {
                    id: 'layer-background',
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
                {
                    id: 'layer-image',
                    type: 'image',
                    z: 1,
                    assetRef: new mongoose.Types.ObjectId().toString(),
                    assetUrl: 'https://images.unsplash.com/photo-1461749280684-dccba630e2f6?w=1600',
                    assetAlt: 'code photo',
                    position: { x: 0, y: 0, width: 100, height: 100 },
                    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
                    entrance: 'fade',
                    exit: 'fade',
                    emphasis: 'none',
                    keyframes: [],
                },
                {
                    id: 'layer-text',
                    type: 'text',
                    z: 1,
                    text: 'Chunk contract',
                    role: 'headline',
                    position: { x: 10, y: 30, width: 80, height: 40 },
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
    totalDurationSec: 3,
    generatedBy: 'fallback',
};

let mongod: MongoMemoryServer;

beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    await mongoose.connect(mongod.getUri());
}, 120_000);

afterAll(async () => {
    await mongoose.disconnect();
    await mongod.stop();
});

const setupUploads = () => {
    uploads.video.mockReset();
    uploads.poster.mockReset();
    uploads.fetchVideo.mockReset();
    uploads.video.mockImplementation(async (buf: Buffer, opts?: { jobId?: string }) => {
        const url = `https://res.cloudinary.com/demo/video/upload/ad-${opts?.jobId ?? 'chunk'}.mp4`;
        return { publicId: 'chunk/video', secureUrl: url, resourceType: 'video', uploadedAt: new Date() };
    });
    uploads.poster.mockResolvedValue({
        publicId: 'chunk/poster',
        secureUrl: 'https://res.cloudinary.com/demo/image/upload/ad-chunk.jpg',
        resourceType: 'image',
        uploadedAt: new Date(),
    });
    uploads.fetchVideo.mockImplementation(async () => {
        const [buf] = uploads.video.mock.calls[0] as [Buffer];
        return { buffer: buf, bytes: buf.length, finalUrl: 'https://res.cloudinary.com/demo/video/upload/ad-chunk.mp4', etag: 'e', contentType: 'video/mp4' };
    });
};

const createChunkJob = async (index: number, count: number, videoStyle?: 'animation') => {
    const userId = new mongoose.Types.ObjectId();
    const project = await Project.create({ title: 'Chunk Brand' });
    const ad = await AdvertisementProject.create({
        userId,
        projectId: project._id,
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
    const job = await AdvertisementRenderJob.create({
        advertisementId: ad._id,
        projectId: project._id,
        userId,
        status: 'rendering',
        config: {
            resolution: '720p',
            fps: 30,
            aspectRatio: '16:9',
            width: 1280,
            height: 720,
            compositionHash: videoStyle ? compositionHash(motion, videoStyle) : compositionHash(motion),
            watermark: true,
            ...(videoStyle ? { videoStyle } : {}),
            chunk: { index, count, groupId: 'group-1' },
        },
        motionOverride: motion,
        attempt: 1,
        maxAttempts: 2,
        workerId: 'chunk-contract',
        heartbeatAt: new Date(),
        startedAt: new Date(),
        progress: { percent: 1, stage: 'rendering', frame: 0, totalFrames: 162 },
        cancelRequested: false,
        quotaReserved: true,
        creditsReserved: 0,
    });
    return { ad, job };
};

describe('chunk render jobs', () => {
    it('renders the first chunk with the branded intro and leaves the ad unfinished', async () => {
        setupUploads();
        const { ad, job } = await createChunkJob(0, 2);
        await executeRenderJob(job);
        const done = await AdvertisementRenderJob.findById(job._id).lean();
        expect(done?.status).toBe('completed');
        // Intro adds 2.4s to the 3s slice.
        expect(done?.output?.durationSec).toBeGreaterThan(5);
        expect(done?.output?.verification?.audioStreams).toBe(0);
        const updatedAd = await AdvertisementProject.findById(ad._id).lean();
        expect(updatedAd?.status).toBe('rendering');
        expect(updatedAd?.renderStale).toBe(true);
        expect(updatedAd?.mp4Url).toBeFalsy();
    }, 180_000);

    it('renders a later chunk without the intro and leaves the ad unfinished', async () => {
        setupUploads();
        const { ad, job } = await createChunkJob(1, 2);
        await executeRenderJob(job);
        const done = await AdvertisementRenderJob.findById(job._id).lean();
        expect(done?.status).toBe('completed');
        expect(done?.output?.durationSec).toBeGreaterThan(2.5);
        expect(done?.output?.durationSec).toBeLessThan(3.5);
        const updatedAd = await AdvertisementProject.findById(ad._id).lean();
        expect(updatedAd?.status).toBe('rendering');
        expect(updatedAd?.renderStale).toBe(true);
    }, 180_000);

    it('reports why an animation chunk with no window of its own drew the motion composition', async () => {
        setupUploads();
        const { job } = await createChunkJob(1, 2, 'animation');
        await executeRenderJob(job);
        const done = await AdvertisementRenderJob.findById(job._id).lean();
        expect(done?.status).toBe('completed');
        expect(done?.output?.drawnWith).toBe('motion');
        expect(done?.output?.drawFallbackReason).toMatch(/no scenes window of its own/);
    }, 180_000);
});
