/**
 * Local QA experiment (opt-in): renders one ad as two chunk jobs (scene groups) and joins the
 * MP4s with ffmpeg's lossless concat demuxer, exactly like a chunked long-video pipeline would.
 * Verifies: joined duration/frame count, codec params, black frames at the join, and the look
 * of the join. Skipped unless RENDER_QA=1.
 *
 *   RENDER_QA=1 npx vitest run tests/local-chunk-concat.qa.test.ts
 */
import { execFileSync } from 'node:child_process';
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

const IMAGES = [
    'https://images.unsplash.com/photo-1461749280684-dccba630e2f6?w=1600',
    'https://images.unsplash.com/photo-1518770660439-4636190af475?w=1600',
    'https://images.unsplash.com/photo-1550751827-4bd374c3f58b?w=1600',
    'https://images.unsplash.com/photo-1498050108023-c5249f4df085?w=1600',
];

const SCENE_SEC = 2.5;

const scene = (
    n: number,
    headline: string,
    transitionIn: 'fade' | 'cut',
    transitionOut: 'fade' | 'cut',
    edge: 'middle' | 'first' | 'last' | 'only' = 'middle',
): MotionScene => ({

    sceneId: `scene-${n}`,
    sourceSectionId: `scene-${n}`,
    intent: `chunk QA scene ${n}`,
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
            entrance: transitionIn === 'cut' ? 'none' : 'fade',
            exit: transitionOut === 'cut' ? 'none' : 'fade',
            emphasis: 'none',
            keyframes: [],
        },
        {
            id: `img-${n}`,
            type: 'image',
            z: 1,
            assetRef: new mongoose.Types.ObjectId().toString(),
            assetUrl: IMAGES[(n - 1) % IMAGES.length],
            assetAlt: `scene ${n} photo`,
            position: { x: 0, y: 0, width: 100, height: 100 },
            transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
            entrance: transitionIn === 'cut' ? 'none' : 'fade',
            exit: transitionOut === 'cut' ? 'none' : 'fade',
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
            entrance: transitionIn === 'cut' ? 'none' : 'fade',
            exit: transitionOut === 'cut' ? 'none' : 'fade',
            emphasis: 'none',
            keyframes: [],
        },
    ],
    transitionIn: { type: transitionIn, durationSec: transitionIn === 'cut' ? 0 : 0.6 },
    transitionOut: { type: transitionOut, durationSec: transitionOut === 'cut' ? 0 : 0.6 },
});

const motion = (scenes: MotionScene[], seed: string): MotionProject => ({
    schemaVersion: MOTION_SCHEMA_VERSION,
    presetLibraryVersion: PRESET_LIBRARY_VERSION,
    promptVersion: PROMPT_VERSION,
    seed,
    contentLanguage: 'ar',
    direction: 'rtl',
    scenes,
    totalDurationSec: scenes.reduce((s, x) => s + x.durationSec, 0),
    generatedBy: 'fallback',
});

const ffprobe = (file: string): { duration: number; frames: number; codec: string; width: number; height: number; pixFmt: string } => {
    const out = execFileSync('ffprobe', [
        '-v', 'error', '-select_streams', 'v:0',
        '-show_entries', 'stream=codec_name,width,height,pix_fmt,nb_frames:format=duration',
        '-of', 'json', file,
    ]).toString();
    const j = JSON.parse(out);
    return {
        duration: Number(j.format.duration),
        frames: Number(j.streams[0].nb_frames),
        codec: j.streams[0].codec_name,
        width: j.streams[0].width,
        height: j.streams[0].height,
        pixFmt: j.streams[0].pix_fmt,
    };
};

describe.skipIf(!process.env.RENDER_QA)('chunked render + lossless concat (opt-in)', () => {
    let mongod: MongoMemoryServer;

    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        await mongoose.connect(mongod.getUri());
    }, 120_000);

    afterAll(async () => {
        await mongoose.disconnect();
        await mongod.stop();
    });

    it('renders two chunk jobs and joins them without re-encoding', async () => {
        // Chunk A: scenes 1-2. Chunk B: scenes 3-4. The join edge is a hard cut on both sides
        // (transitionOut of A's last scene = cut, transitionIn of B's first scene = cut), so no
        // black pulse can appear at the concat point. Crossfades stay inside each chunk.
        const chunkA = motion([scene(1, 'المشهد الأول', 'fade', 'fade'), scene(2, 'آخر مشهد في الجزء الأول', 'fade', 'cut')], 'chunk-a');
        const chunkB = motion([scene(3, 'أول مشهد في الجزء التاني', 'cut', 'fade'), scene(4, 'المشهد الأخير', 'fade', 'fade')], 'chunk-b');

        const buffers: Buffer[] = [];
        let call = 0;
        const timings: number[] = [];
        uploads.video.mockImplementation(async (buf: Buffer) => {
            writeFileSync(`/tmp/chunk-${call}.mp4`, buf);
            buffers.push(buf);
            const url = `https://res.cloudinary.com/demo/video/upload/ad-chunk-${call}.mp4`;
            call += 1;
            return { publicId: `ad-chunk-${call}/video`, secureUrl: url, resourceType: 'video', uploadedAt: new Date() };
        });
        uploads.poster.mockResolvedValue({
            publicId: 'ad-chunk/poster',
            secureUrl: 'https://res.cloudinary.com/demo/image/upload/ad-chunk.jpg',
            resourceType: 'image',
            uploadedAt: new Date(),
        });
        uploads.fetchVideo.mockImplementation(async (url: string) => {
            const idx = Number(url.match(/chunk-(\d)/)?.[1] ?? 0);
            const buffer = buffers[idx];
            return { buffer, bytes: buffer.length, finalUrl: url, etag: 'qa-etag', contentType: 'video/mp4' };
        });

        for (const [i, m] of [chunkA, chunkB].entries()) {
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
                motionProject: m,
                motionVersion: 1,
                compositionHash: compositionHash(m),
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
                    resolution: '1080p',
                    fps: 30,
                    aspectRatio: '16:9',
                    width: 1920,
                    height: 1080,
                    compositionHash: compositionHash(m),
                    watermark: true,
                },
                attempt: 1,
                maxAttempts: 2,
                workerId: 'chunk-qa',
                heartbeatAt: new Date(),
                startedAt: new Date(),
                progress: { percent: 1, stage: 'rendering', frame: 0, totalFrames: m.totalDurationSec * 30 },
                cancelRequested: false,
                quotaReserved: true,
                creditsReserved: 0,
            });
            const t0 = Date.now();
            await executeRenderJob(job);
            timings.push(Date.now() - t0);
            const done = await AdvertisementRenderJob.findById(job._id).lean();
            expect(done?.status).toBe('completed');
        }

        // Lossless concat (demuxer, stream copy) exactly as a merge step would do it.
        writeFileSync('/tmp/chunks.txt', '/tmp/chunk-0.mp4\n/tmp/chunk-1.mp4\n'.replace(/^(.+)$/gm, "file '$1'"));
        execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', '/tmp/chunks.txt', '-c', 'copy', '/tmp/chunk-joined.mp4']);

        const a = ffprobe('/tmp/chunk-0.mp4');
        const b = ffprobe('/tmp/chunk-1.mp4');
        const joined = ffprobe('/tmp/chunk-joined.mp4');
        console.log('chunkA', JSON.stringify(a), 'chunkB', JSON.stringify(b), 'joined', JSON.stringify(joined), 'renderMs', timings);

        expect(joined.codec).toBe('h264');
        expect(joined.width).toBe(1920);
        expect(joined.height).toBe(1080);
        expect(joined.frames).toBe(a.frames + b.frames);
        expect(Math.abs(joined.duration - (a.duration + b.duration))).toBeLessThan(0.15);

        // Black-frame scan over the whole joined video (the join sits at 5s).
        const black = execFileSync('sh', [
            '-c',
            "ffmpeg -i /tmp/chunk-joined.mp4 -vf blackdetect=d=0.1:pix_th=0.10 -an -f null - 2>&1 | grep blackdetect || true",
        ]).toString();
        console.log('blackdetect:', black.trim() || '(none above threshold)');
    }, 900_000);
});
