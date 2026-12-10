/**
 * A chunked animation render, end to end, with storage stubbed and nothing uploaded.
 *
 * REAL: the queue, the chunk jobs (local Chrome, real ffmpeg), the hook that queues the merge job
 * when the last chunk completes, the merge job (lossless concat plus validation). STUBBED: cloud
 * storage, which hands the worker's own bytes back. The existing merge and chunk contract tests use
 * motion projects and lavfi fixtures, so none of them drew a scenes chunk or joined one.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const uploads = vi.hoisted(() => ({ video: vi.fn(), poster: vi.fn(), destroy: vi.fn(), fetchVideo: vi.fn() }));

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

import { AudioSuggestion } from '../src/modules/audio/audio.model';
import { Project } from '../src/modules/projects/projects.model';
import { AdvertisementProject, AdvertisementRenderJob } from '../src/modules/advertisements/advertisements.model';
import { compositionHash, scenesCompositionHash } from '../src/modules/advertisements/composition-hash';
import { MOTION_SCHEMA_VERSION, PRESET_LIBRARY_VERSION, PROMPT_VERSION, type MotionProject } from '../src/modules/advertisements/motion.schema';
import { BUILT_IN_THEME } from '../src/modules/advertisements/scene-theme';
import { renderService } from '../src/modules/advertisements/render-queue';
import { executeRenderJob } from '../src/modules/advertisements/render.worker';

const sceneOf = (id: string, start: number, end: number, text: string) => ({
    id,
    section: 'القصة',
    start,
    end,
    narration: 'كلمة واحدة',
    words: [['كلمة', start, start + (end - start) / 2], ['واحدة', start + (end - start) / 2, end]],
    components: [{ kind: 'kinetic', props: { size: 84, words: [{ text, at: 0, accent: true }] } }],
});
const base = { version: 'scenes.v1', language: 'ar', direction: 'rtl', topic: 'chunk', theme: BUILT_IN_THEME };
const whole = { ...base, scenes: [sceneOf('s1', 0, 3, 'واحد'), sceneOf('s2', 3, 6, 'اتنين'), sceneOf('s3', 6, 9, 'تلاتة'), sceneOf('s4', 9, 12, 'اربعة')] };
const chunkProject = (from: number) => ({
    ...base,
    scenes: whole.scenes.slice(from, from + 2).map((s) => ({
        ...s,
        start: s.start - whole.scenes[from].start,
        end: s.end - whole.scenes[from].start,
        words: s.words.map(([w, a, b]) => [w, (a as number) - whole.scenes[from].start, (b as number) - whole.scenes[from].start]),
    })),
});

const scene = (id: string, d: number) => ({
    sceneId: id, sourceSectionId: id, intent: id, durationSec: d, language: 'ar', direction: 'rtl' as const,
    layers: [{ id: `bg-${id}`, type: 'background' as const, z: 0, position: { x: 0, y: 0, width: 100, height: 100 }, style: { background: '#0B0D14' }, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, entrance: 'fade' as const, exit: 'fade' as const, emphasis: 'none' as const, keyframes: [] },
        { id: `h-${id}`, type: 'text' as const, z: 2, text: 'كلمة', role: 'headline' as const, position: { x: 8, y: 60, width: 84, height: 22 }, style: { color: '#FFFFFF', fontSize: 72, fontWeight: 800 }, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, entrance: 'fade' as const, exit: 'fade' as const, emphasis: 'none' as const, keyframes: [] }],
    transitionIn: { type: 'cut' as const, durationSec: 0 }, transitionOut: { type: 'cut' as const, durationSec: 0 },
});
const motion: MotionProject = {
    schemaVersion: MOTION_SCHEMA_VERSION, presetLibraryVersion: PRESET_LIBRARY_VERSION, promptVersion: PROMPT_VERSION,
    seed: 'scenes-chunk', contentLanguage: 'ar', direction: 'rtl', scenes: [scene('m1', 4), scene('m2', 4)], totalDurationSec: 8, generatedBy: 'fallback',
};

let mongod: MongoMemoryServer;
beforeAll(async () => { mongod = await MongoMemoryServer.create(); await mongoose.connect(mongod.getUri()); }, 120_000);
afterAll(async () => { await mongoose.disconnect(); await mongod.stop(); });

const probe = (file: string) => {
    const j = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-count_frames', '-show_entries', 'stream=codec_name,nb_read_frames:format=duration', '-of', 'json', file]).toString());
    return { codec: j.streams[0].codec_name as string, frames: Number(j.streams[0].nb_read_frames), duration: Number(j.format.duration) };
};

describe.skipIf(!process.env.RENDER_QA)('chunked animation: chunks, merge hook, merge job (storage stubbed)', () => {
    const runRoundTrip = async (branded: boolean) => {
        const store = new Map<string, Buffer>();
        let n = 0;
        uploads.video.mockImplementation(async (buf: Buffer) => {
            const url = `https://res.cloudinary.com/demo/video/upload/rt-${n}.mp4`;
            store.set(url, buf);
            n += 1;
            return { publicId: `rt-${n}/video`, secureUrl: url, resourceType: 'video', uploadedAt: new Date() };
        });
        uploads.poster.mockResolvedValue({ publicId: 'rt/poster', secureUrl: 'https://res.cloudinary.com/demo/image/upload/rt.jpg', resourceType: 'image', uploadedAt: new Date() });
        uploads.fetchVideo.mockImplementation(async (url: string) => {
            const buffer = store.get(url)!;
            return { buffer, bytes: buffer.length, finalUrl: url, etag: 'e', contentType: 'video/mp4' };
        });

        const userId = new mongoose.Types.ObjectId();
        // A brand name is the Project's title. Before the fix, a merge of a branded ad shifted the
        // whole-video audio by the 2.4s motion intro that a scenes render never draws.
        const projectId = branded ? (await Project.create({ title: 'Avyra Brand' }))._id : new mongoose.Types.ObjectId();
        if (branded) {
            // One tone, 0.2s long, that starts exactly 0.5s into the narration.
            execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=1000:duration=0.2:sample_rate=24000', '-af', 'adelay=500|500,apad=whole_dur=12', '-ac', '1', '/tmp/rt-narration.wav']);
            const wav = readFileSync('/tmp/rt-narration.wav');
            const realFetch = globalThis.fetch;
            vi.stubGlobal('fetch', async (input: unknown, init?: unknown) => {
                const url = typeof input === 'string' ? input : String((input as { url?: string }).url ?? input);
                if (url.includes('rt-narration')) return new Response(wav, { status: 200, headers: { 'content-type': 'audio/wav' } });
                return realFetch(input as never, init as never);
            });
            await AudioSuggestion.create({ projectId, fileUrl: 'https://res.cloudinary.com/demo/video/upload/rt-narration.wav', assetType: 'narration', volume: 1, isDeleted: false });
        }
        const ad = await AdvertisementProject.create({
            userId, projectId, contentLanguage: 'ar', direction: 'rtl', languageConfirmed: true, languageSource: 'content-detected',
            languageConfidence: 1, voiceSource: 'none', motionProject: motion, motionVersion: 1, compositionHash: compositionHash(motion),
            status: 'rendering', renderStale: true, aspectRatio: '16:9', videoStyle: 'animation', scenesProject: whole,
        });
        const groupId = 'rt-group';
        const jobBase = {
            advertisementId: ad._id, projectId, userId, status: 'queued', attempt: 0, maxAttempts: 2, heartbeatAt: new Date(),
            progress: { percent: 0, stage: 'queued', frame: 0, totalFrames: 0 }, cancelRequested: false, quotaReserved: true, creditsReserved: 0,
        };
        const cfg = { resolution: '720p' as const, fps: 30 as const, aspectRatio: '16:9' as const, width: 1280, height: 720, watermark: false, videoStyle: 'animation' as const };
        for (const index of [0, 1]) {
            const project = chunkProject(index * 2);
            await AdvertisementRenderJob.create({
                ...jobBase,
                config: { ...cfg, scenesOverride: project, compositionHash: scenesCompositionHash(project, 'animation'), chunk: { index, count: 2, groupId } },
            });
        }

        const order: string[] = [];
        for (let guard = 0; guard < 4; guard += 1) {
            const job = await renderService.claimNext('roundtrip');
            if (!job) break;
            order.push(job.config.chunk?.merge ? 'merge' : `chunk${job.config.chunk?.index}`);
            await executeRenderJob(job);
            const after = await AdvertisementRenderJob.findById(job._id).lean();
            expect(after?.status, `${order.at(-1)} ended ${after?.status}: ${JSON.stringify((after as any)?.error ?? {})}`).toBe('completed');
        }
        expect(order).toEqual(['chunk0', 'chunk1', 'merge']);

        const merged = await AdvertisementRenderJob.findOne({ 'config.chunk.merge': true }).lean();
        const url = merged!.output!.mp4Url!;
        writeFileSync('/tmp/roundtrip.mp4', store.get(url)!);
        const out = probe('/tmp/roundtrip.mp4');
        console.log('roundtrip', JSON.stringify(out), 'order', order.join(','));
        expect(out.codec).toBe('h264');
        expect(out.frames).toBe(360);
        expect(Math.abs(out.duration - 12)).toBeLessThan(0.2);
        const finished = await AdvertisementProject.findById(ad._id).lean();
        expect(finished?.status).toBe('completed');
        expect(finished?.mp4Url).toBe(url);
        // The panel's claim about what drew the video has to hold on the worker path and the merge.
        expect(finished?.drawnWith).toBe('scenes');
        expect(merged!.output!.drawnWith).toBe('scenes');
        if (branded) {
            vi.unstubAllGlobals();
            const log = execFileSync('sh', ['-c', 'ffmpeg -hide_banner -i /tmp/roundtrip.mp4 -af silencedetect=noise=-40dB:d=0.1 -vn -f null - 2>&1 || true']).toString();
            const firstSoundAt = Number(log.match(/silence_end: ([\d.]+)/)?.[1]);
            console.log('first sound at', firstSoundAt, 'audio streams', log.includes('Audio:'));
            expect(log).toContain('Audio:');
            // Narration says 0.5s. The intro shift would put it at 2.9s.
            expect(Math.abs(firstSoundAt - 0.5)).toBeLessThan(0.15);
        }
    };
    it('draws two scenes chunks and the queued merge job joins them into the whole video', () => runRoundTrip(false), 240_000);
    it('lays the narration at its own clock when the ad has a brand: no intro shift at the join', () => runRoundTrip(true), 240_000);
});
