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
import { executeRenderJob } from '../src/modules/advertisements/render.worker';

const motion: MotionProject = {
    schemaVersion: MOTION_SCHEMA_VERSION,
    presetLibraryVersion: PRESET_LIBRARY_VERSION,
    promptVersion: PROMPT_VERSION,
    seed: 'worker-contract',
    contentLanguage: 'en',
    direction: 'ltr',
    scenes: [
        {
            sceneId: 'scene-1',
            sourceSectionId: 'scene-1',
            intent: 'A deterministic contract fixture',
            durationSec: 0.5,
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
                    id: 'layer-text',
                    type: 'text',
                    z: 1,
                    text: 'Render contract',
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
    totalDurationSec: 0.5,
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

describe('render worker contract', () => {
    it('captures frames, validates and re-fetches the MP4, then completes the job', async () => {
        const videoUrl = 'https://res.cloudinary.com/demo/video/upload/ad-worker-contract.mp4';
        uploads.video.mockResolvedValue({
            publicId: 'ad-worker-contract/video',
            secureUrl: videoUrl,
            resourceType: 'video',
            uploadedAt: new Date(),
        });
        uploads.poster.mockResolvedValue({
            publicId: 'ad-worker-contract/poster',
            secureUrl: 'https://res.cloudinary.com/demo/image/upload/ad-worker-contract.jpg',
            resourceType: 'image',
            uploadedAt: new Date(),
        });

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
        const job = await AdvertisementRenderJob.create({
            advertisementId: ad._id,
            projectId,
            userId,
            status: 'rendering',
            config: {
                resolution: '720p',
                fps: 30,
                aspectRatio: '16:9',
                width: 1280,
                height: 720,
                compositionHash: compositionHash(motion),
                watermark: true,
            },
            attempt: 1,
            maxAttempts: 2,
            workerId: 'contract-worker',
            heartbeatAt: new Date(),
            startedAt: new Date(),
            progress: { percent: 1, stage: 'rendering', frame: 0, totalFrames: 15 },
            cancelRequested: false,
            quotaReserved: true,
            creditsReserved: 0,
        });

        uploads.fetchVideo.mockImplementation(async () => {
            const [videoBuffer] = uploads.video.mock.calls[0] as [Buffer];
            return {
                buffer: videoBuffer,
                bytes: videoBuffer.length,
                finalUrl: videoUrl,
                etag: 'contract-etag',
                contentType: 'video/mp4',
            };
        });

        await executeRenderJob(job);

        expect(uploads.video).toHaveBeenCalledTimes(1);
        expect(uploads.poster).toHaveBeenCalledTimes(1);
        expect(uploads.fetchVideo).toHaveBeenCalledWith(
            videoUrl,
            expect.objectContaining({ timeoutMs: 60_000 })
        );
        const [videoBuffer] = uploads.video.mock.calls[0] as [Buffer];
        expect(videoBuffer.length).toBeGreaterThan(1000);
        await expect(uploads.fetchVideo.mock.results[0].value).resolves.toMatchObject({
            buffer: videoBuffer,
            bytes: videoBuffer.length,
            finalUrl: videoUrl,
            etag: 'contract-etag',
            contentType: 'video/mp4',
        });

        const completed = await AdvertisementRenderJob.findById(job._id).lean();
        expect(completed?.status).toBe('completed');
        expect(completed?.progress.percent).toBe(100);
        expect(completed?.output?.mp4Url).toBe(
            'https://res.cloudinary.com/demo/video/upload/ad-worker-contract.mp4'
        );
        expect(completed?.output?.durationSec).toBeGreaterThan(0.3);
        expect(completed?.output?.durationSec).toBeLessThan(1.3);
        const verification = completed?.output?.verification;
        expect(verification).toMatchObject({
            source: 'cloudinary',
            codec: 'h264',
            // ffmpeg 8 reports the full-range 4:2:0 variant as yuvj420p; both are valid 4:2:0 H.264.
            pixFmt: expect.stringMatching(/^yuvj?420p$/),
            frameCount: 15,
            audioStreams: 0,
            sampledScenes: 1,
            remoteBytes: videoBuffer.length,
            finalUrl: videoUrl,
            etag: 'contract-etag',
            contentType: 'video/mp4',
        });
        expect(verification?.localSha256).toMatch(/^[a-f\d]{64}$/i);
        expect(verification?.remoteSha256).toBe(verification?.localSha256);
        expect(verification?.frameSamples).toHaveLength(1);
        expect(verification?.frameSamples[0]?.timeSec).toBeGreaterThanOrEqual(0);
        expect(verification?.frameSamples[0]?.sha256).toMatch(/^[a-f\d]{64}$/i);
        expect(completed?.output?.verification.verifiedAt).toBeInstanceOf(Date);
        expect(completed?.output?.verification.blackDetectSeconds).toBeGreaterThanOrEqual(0);
        expect(completed?.output?.width).toBe(1280);
        expect(completed?.output?.height).toBe(720);
        expect(completed?.output?.fps).toBe(30);

        const updatedAd = await AdvertisementProject.findById(ad._id).lean();
        expect(updatedAd?.status).toBe('completed');
        expect(updatedAd?.renderStale).toBe(false);
    }, 180_000);
});
