/**
 * Local QA render harness (opt-in): renders a realistic multi-scene Arabic ad end-to-end
 * through executeRenderJob at 1080p and >30s, saves the MP4 and poster to /tmp for visual
 * inspection. Skipped unless RENDER_QA=1 so CI stays fast and offline-safe.
 *
 *   RENDER_QA=1 npx vitest run tests/local-render.qa.test.ts
 */
import { writeFileSync } from 'node:fs';

import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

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
    type MotionScene,
} from '../src/modules/advertisements/motion.schema';
import { executeRenderJob } from '../src/modules/advertisements/render.worker';

const IMAGES = {
    code: 'https://images.unsplash.com/photo-1461749280684-dccba630e2f6?w=1600',
    circuit: 'https://images.unsplash.com/photo-1518770660439-4636190af475?w=1600',
    cyber: 'https://images.unsplash.com/photo-1550751827-4bd374c3f58b?w=1600',
    laptop: 'https://images.unsplash.com/photo-1498050108023-c5249f4df085?w=1600',
};

const SCENE_SEC = 8;

const scene = (
    n: number,
    headline: string,
    caption: string,
    imageUrl: string,
): MotionScene => ({
    sceneId: `scene-${n}`,
    sourceSectionId: `scene-${n}`,
    intent: `QA scene ${n}`,
    durationSec: SCENE_SEC,
    language: 'ar',
    direction: 'rtl',
    layers: [
        {
            id: `bg-${n}`,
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
            id: `img-${n}`,
            type: 'image',
            z: 1,
            assetRef: new mongoose.Types.ObjectId().toString(),
            assetUrl: imageUrl,
            assetAlt: `scene ${n} photo`,
            position: { x: 0, y: 0, width: 100, height: 100 },
            transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
            entrance: 'fade',
            exit: 'fade',
            emphasis: 'none',
            keyframes: [],
        },
        {
            id: `headline-${n}`,
            type: 'text',
            z: 2,
            text: headline,
            role: 'headline',
            position: { x: 8, y: 60, width: 84, height: 22 },
            style: { color: '#FFFFFF', fontSize: 72, fontWeight: 800 },
            transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
            entrance: 'fade',
            exit: 'fade',
            emphasis: 'none',
            keyframes: [],
        },
        {
            id: `caption-${n}`,
            type: 'text',
            z: 3,
            text: caption,
            role: 'caption',
            position: { x: 8, y: 84, width: 84, height: 10 },
            style: { color: '#C9CED6', fontSize: 34, fontWeight: 500 },
            transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
            entrance: 'fade',
            exit: 'fade',
            emphasis: 'none',
            keyframes: [],
        },
    ],
    transitionIn: { type: 'fade', durationSec: 0.6 },
    transitionOut: { type: 'fade', durationSec: 0.6 },
});

const motion: MotionProject = {
    schemaVersion: MOTION_SCHEMA_VERSION,
    presetLibraryVersion: PRESET_LIBRARY_VERSION,
    promptVersion: PROMPT_VERSION,
    seed: 'local-qa-arabic',
    contentLanguage: 'ar',
    direction: 'rtl',
    scenes: [
        // Single-word headline: must stay on one line (RTL orphan-letter regression).
        scene(1, 'البرمجة', 'ليه لازم تتعلمها دلوقتي', IMAGES.code),
        // Longer headline: must wrap into balanced lines, not letter-salad.
        scene(2, 'الذكاء الاصطناعي بيغير شغل المبرمجين', 'وده بيحصل أسرع مما تتخيل', IMAGES.circuit),
        scene(3, 'أدوات مجانية تبدأ بيها', 'من غير ما تدفع مليم', IMAGES.cyber),
        scene(4, 'ابدأ دلوقتي', 'أول خطوة أهم من الخطة', IMAGES.laptop),
    ],
    totalDurationSec: 4 * SCENE_SEC,
    generatedBy: 'fallback',
};

describe.skipIf(!process.env.RENDER_QA)('local QA render (opt-in)', () => {
    let mongod: MongoMemoryServer;

    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        await mongoose.connect(mongod.getUri());
    }, 120_000);

    afterAll(async () => {
        await mongoose.disconnect();
        await mongod.stop();
    });

    it('renders a 32-second Arabic ad at 1080p and saves it for inspection', async () => {
        const videoUrl = 'https://res.cloudinary.com/demo/video/upload/ad-local-qa.mp4';
        uploads.video.mockImplementation(async (buf: Buffer) => {
            writeFileSync('/tmp/local-render-qa.mp4', buf);
            return {
                publicId: 'ad-local-qa/video',
                secureUrl: videoUrl,
                resourceType: 'video',
                uploadedAt: new Date(),
            };
        });
        uploads.poster.mockImplementation(async (buf: Buffer) => {
            writeFileSync('/tmp/local-render-qa-poster.jpg', buf);
            return {
                publicId: 'ad-local-qa/poster',
                secureUrl: 'https://res.cloudinary.com/demo/image/upload/ad-local-qa.jpg',
                resourceType: 'image',
                uploadedAt: new Date(),
            };
        });
        uploads.fetchVideo.mockImplementation(async () => {
            const [videoBuffer] = uploads.video.mock.calls[0] as [Buffer];
            return {
                buffer: videoBuffer,
                bytes: videoBuffer.length,
                finalUrl: videoUrl,
                etag: 'qa-etag',
                contentType: 'video/mp4',
            };
        });

        const userId = new mongoose.Types.ObjectId();
        const projectId = new mongoose.Types.ObjectId();
        const ad = await AdvertisementProject.create({
            userId,
            projectId,
            contentLanguage: 'ar',
            direction: 'rtl',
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
        const fps = 30;
        const job = await AdvertisementRenderJob.create({
            advertisementId: ad._id,
            projectId,
            userId,
            status: 'rendering',
            config: {
                resolution: '1080p',
                fps,
                aspectRatio: '16:9',
                width: 1920,
                height: 1080,
                compositionHash: compositionHash(motion),
                watermark: true,
            },
            attempt: 1,
            maxAttempts: 2,
            workerId: 'local-qa',
            heartbeatAt: new Date(),
            startedAt: new Date(),
            progress: { percent: 1, stage: 'rendering', frame: 0, totalFrames: 4 * SCENE_SEC * fps },
            cancelRequested: false,
            quotaReserved: true,
            creditsReserved: 0,
        });

        await executeRenderJob(job);

        const completed = await AdvertisementRenderJob.findById(job._id).lean();
        expect(completed?.status).toBe('completed');
        expect(completed?.output?.width).toBe(1920);
        expect(completed?.output?.height).toBe(1080);
        expect(completed?.output?.durationSec).toBeGreaterThan(30);
        expect(completed?.output?.verification?.frameCount).toBe(4 * SCENE_SEC * fps);
        console.log('verification', JSON.stringify(completed?.output?.verification, null, 2));
    }, 900_000);
});
