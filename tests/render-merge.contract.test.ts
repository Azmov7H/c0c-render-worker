/**
 * Merge-job contract: given completed chunk jobs, the merge job joins their MP4s losslessly,
 * completes the advertisement, and reports the whole video's verified metadata. Chunk buffers
 * are tiny lavfi MP4s (same codec params as the real encoder), so no browser render is needed.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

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

const scene = (id: string, durationSec: number) => ({
    sceneId: id,
    sourceSectionId: id,
    intent: id,
    durationSec,
    language: 'en',
    direction: 'ltr' as const,
    layers: [
        {
            id: `bg-${id}`,
            type: 'background' as const,
            z: 0,
            position: { x: 0, y: 0, width: 100, height: 100 },
            style: { background: '#0B0D14' },
            transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
            entrance: 'fade' as const,
            exit: 'fade' as const,
            emphasis: 'none' as const,
            keyframes: [],
        },
    ],
    transitionIn: { type: 'cut' as const, durationSec: 0 },
    transitionOut: { type: 'cut' as const, durationSec: 0 },
});

const motion: MotionProject = {
    schemaVersion: MOTION_SCHEMA_VERSION,
    presetLibraryVersion: PRESET_LIBRARY_VERSION,
    promptVersion: PROMPT_VERSION,
    seed: 'merge-contract',
    contentLanguage: 'en',
    direction: 'ltr',
    scenes: [scene('s1', 1.5), scene('s2', 1.5)],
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

const lavfiMp4 = (path: string, color: string): Buffer => {
    execFileSync('ffmpeg', [
        '-y', '-hide_banner', '-loglevel', 'error',
        '-f', 'lavfi', '-i', `testsrc=size=1280x720:rate=30:duration=1.5`,
        '-f', 'lavfi', '-i', `color=c=${color}:size=1280x720:rate=30:duration=1.5`,
        '-filter_complex', 'overlay',
        '-c:v', 'libx264', '-preset', 'medium', '-crf', '23', '-pix_fmt', 'yuv420p', '-r', '30',
        path,
    ]);
    return readFileSync(path);
};

describe('merge job', () => {
    it('joins completed chunks losslessly and completes the advertisement', async () => {
        const chunkBuffers = [lavfiMp4('/tmp/merge-fixture-0.mp4', 'red'), lavfiMp4('/tmp/merge-fixture-1.mp4', 'blue')];
        const chunkUrls = [
            'https://res.cloudinary.com/demo/video/upload/ad-merge-chunk-0.mp4',
            'https://res.cloudinary.com/demo/video/upload/ad-merge-chunk-1.mp4',
        ];
        uploads.fetchVideo.mockImplementation(async (url: string) => {
            const idx = url.includes('chunk-0') ? 0 : url.includes('chunk-1') ? 1 : -1;
            if (idx >= 0) {
                const buffer = chunkBuffers[idx];
                return { buffer, bytes: buffer.length, finalUrl: chunkUrls[idx], etag: 'e', contentType: 'video/mp4' };
            }
            const [buf] = uploads.video.mock.calls[0] as [Buffer];
            return { buffer: buf, bytes: buf.length, finalUrl: url, etag: 'e', contentType: 'video/mp4' };
        });
        uploads.video.mockImplementation(async (buf: Buffer) => ({
            publicId: 'merge/video',
            secureUrl: 'https://res.cloudinary.com/demo/video/upload/ad-merged.mp4',
            resourceType: 'video',
            uploadedAt: new Date(),
        }));
        uploads.poster.mockResolvedValue({
            publicId: 'merge/poster',
            secureUrl: 'https://res.cloudinary.com/demo/image/upload/ad-merge.jpg',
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

        const baseJob = {
            advertisementId: ad._id,
            projectId,
            userId,
            attempt: 1,
            maxAttempts: 2,
            heartbeatAt: new Date(),
            progress: { percent: 100, stage: 'completed', frame: 45, totalFrames: 45 },
            cancelRequested: false,
            quotaReserved: true,
            creditsReserved: 0,
        };
        const configFor = (index: number) => ({
            resolution: '720p' as const,
            fps: 30 as const,
            aspectRatio: '16:9' as const,
            width: 1280,
            height: 720,
            compositionHash: compositionHash(motion),
            watermark: true,
            chunk: { index, count: 2, groupId: 'merge-group-1' },
        });
        for (const index of [0, 1]) {
            await AdvertisementRenderJob.create({
                ...baseJob,
                status: 'completed',
                config: configFor(index),
                output: {
                    mp4Url: chunkUrls[index],
                    posterUrl: index === 0 ? 'https://res.cloudinary.com/demo/image/upload/ad-chunk0.jpg' : undefined,
                },
            });
        }
        const mergeJob = await AdvertisementRenderJob.create({
            ...baseJob,
            status: 'rendering',
            workerId: 'merge-contract',
            startedAt: new Date(),
            config: {
                ...configFor(2),
                chunk: { index: 2, count: 2, groupId: 'merge-group-1', merge: true },
            },
        });

        await executeRenderJob(mergeJob);

        const done = await AdvertisementRenderJob.findById(mergeJob._id).lean();
        expect(done?.status).toBe('completed');
        expect(done?.output?.mp4Url).toBe('https://res.cloudinary.com/demo/video/upload/ad-merged.mp4');
        expect(done?.output?.posterUrl).toBe('https://res.cloudinary.com/demo/image/upload/ad-chunk0.jpg');
        expect(done?.output?.durationSec).toBeGreaterThan(2.7);
        expect(done?.output?.durationSec).toBeLessThan(3.3);
        expect(done?.output?.verification?.frameCount).toBe(90);
        expect(done?.output?.verification?.audioStreams).toBe(0);

        const updatedAd = await AdvertisementProject.findById(ad._id).lean();
        expect(updatedAd?.status).toBe('completed');
        expect(updatedAd?.renderStale).toBe(false);
        expect(updatedAd?.mp4Url).toBe('https://res.cloudinary.com/demo/video/upload/ad-merged.mp4');
    }, 180_000);

    it('fails retryably while a chunk is still rendering', async () => {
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
        const mergeJob = await AdvertisementRenderJob.create({
            advertisementId: ad._id,
            projectId,
            userId,
            status: 'rendering',
            attempt: 1,
            maxAttempts: 2,
            workerId: 'merge-contract',
            heartbeatAt: new Date(),
            startedAt: new Date(),
            progress: { percent: 1, stage: 'merging', frame: 0, totalFrames: 2 },
            cancelRequested: false,
            quotaReserved: true,
            creditsReserved: 0,
            config: {
                resolution: '720p',
                fps: 30,
                aspectRatio: '16:9',
                width: 1280,
                height: 720,
                compositionHash: compositionHash(motion),
                watermark: true,
                chunk: { index: 2, count: 2, groupId: 'merge-group-empty', merge: true },
            },
        });
        await expect(executeRenderJob(mergeJob)).rejects.toMatchObject({ code: 'CHUNKS_INCOMPLETE', retryable: true });
    }, 60_000);
});
