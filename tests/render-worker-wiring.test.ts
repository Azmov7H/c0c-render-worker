/**
 * The seam between the API and the worker, pinned where it can actually break.
 *
 * Two regressions this file exists for, both of which had green tests while broken:
 *
 *   1. The captions-off fix was reverted at the call site, rebuilt, and 21 tests still passed,
 *      because they exercised `captionsForRender` alone. What matters is the value the engine is
 *      HANDED, so this drives `executeRenderJob` itself and reads the options it passes on.
 *   2. The motion engine version had no run-time check at all: two copies could disagree and the
 *      only signal was each repository's own digest test. This drives a job queued on another
 *      engine and expects a named refusal rather than frames drawn on the wrong copy.
 *
 * Nothing here draws: Playwright is stubbed to stop the moment the engine has been handed its
 * options, so the test reads the wiring without a browser, a video, or a frame.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const captured = vi.hoisted(() => ({ motionOptions: [] as Array<Record<string, unknown>> }));
const failures = vi.hoisted(() => ({ fail: vi.fn(async () => undefined) }));
const adStore = vi.hoisted(() => ({ current: null as unknown }));
const claimed = vi.hoisted(() => ({ job: null as unknown }));

vi.mock('playwright', () => ({
    chromium: {
        launch: async () => {
            throw Object.assign(new Error('the engine has been handed its options'), {
                code: 'STOPPED_AFTER_OPTIONS',
            });
        },
    },
}));

vi.mock('../src/modules/advertisements/motion-engine', async (importOriginal) => {
    const actual =
        await importOriginal<typeof import('../src/modules/advertisements/motion-engine')>();
    return {
        ...actual,
        // Capture what the engine is handed, then hand back a document the stubbed browser never
        // gets to open.
        renderMotionHtml: (_motion: unknown, options: Record<string, unknown>) => {
            captured.motionOptions.push(options);
            return '<html><body></body></html>';
        },
    };
});

vi.mock('../src/modules/advertisements/render-queue', () => ({
    renderService: {
        claimNext: vi.fn(async () => claimed.job),
        progress: vi.fn(async () => undefined),
        fail: failures.fail,
        isCancelled: vi.fn(async () => false),
        markCancelled: vi.fn(async () => undefined),
        sweepStale: vi.fn(async () => ({ requeued: 0, failed: 0 })),
    },
}));

// The render path reads the ad's own audio and its project. Neither is what this file is about, and
// a real query here would need a database that has nothing to do with the wiring under test.
vi.mock('../src/modules/audio/audio.model', () => {
    const query = (): Record<string, unknown> => {
        const q: Record<string, unknown> = {};
        q.lean = async () => null;
        q.sort = () => q;
        return q;
    };
    return { AudioSuggestion: { findOne: () => query() } };
});

vi.mock('../src/modules/projects/projects.model', () => {
    const query = (): Record<string, unknown> => {
        const q: Record<string, unknown> = {};
        q.select = () => q;
        q.lean = async () => null;
        return q;
    };
    return { Project: { findById: () => query(), findOne: () => query() } };
});

vi.mock('../src/modules/advertisements/advertisements.repository', () => ({
    advertisementsRepository: { findById: vi.fn(async () => adStore.current) },
}));

import { compositionHash } from '../src/modules/advertisements/composition-hash';
import {
    MOTION_SCHEMA_VERSION,
    PRESET_LIBRARY_VERSION,
    PROMPT_VERSION,
    type MotionProject,
} from '../src/modules/advertisements/motion.schema';
import {
    MOTION_ENGINE_PREVIOUS_VERSION,
    MOTION_ENGINE_SHIPPED_VERSIONS,
    MOTION_ENGINE_VERSION,
    motionVersionMismatch,
    motionVersionStale,
} from '../src/modules/advertisements/motion-version';
import { runWorkerOnce } from '../src/modules/advertisements/render.worker';
import type { IAdvertisementRenderJob } from '../src/modules/advertisements/advertisements.model';

const motion: MotionProject = {
    schemaVersion: MOTION_SCHEMA_VERSION,
    presetLibraryVersion: PRESET_LIBRARY_VERSION,
    promptVersion: PROMPT_VERSION,
    seed: 'wiring',
    contentLanguage: 'en',
    direction: 'ltr',
    scenes: [
        {
            sceneId: 'scene-1',
            sourceSectionId: 'scene-1',
            intent: 'A wiring fixture',
            durationSec: 1,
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
                    text: 'Wiring',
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
    totalDurationSec: 1,
    generatedBy: 'fallback',
};

const jobWith = (config: Record<string, unknown>) =>
    ({
        _id: 'job-wiring',
        advertisementId: 'ad-wiring',
        status: 'rendering',
        config: {
            resolution: '720p',
            fps: 30,
            aspectRatio: '9:16',
            width: 540,
            height: 960,
            compositionHash: compositionHash(motion),
            watermark: false,
            ...config,
        },
        attempt: 1,
        maxAttempts: 2,
        progress: { percent: 1, stage: 'rendering', frame: 0, totalFrames: 30 },
        cancelRequested: false,
    }) as unknown as IAdvertisementRenderJob;

beforeEach(() => {
    captured.motionOptions.length = 0;
    failures.fail.mockClear();
    claimed.job = null;
    adStore.current = {
        _id: 'ad-wiring',
        contentLanguage: 'en',
        direction: 'ltr',
        motionProject: motion,
        compositionHash: compositionHash(motion),
    };
});

describe('what the worker hands the engine', () => {
    it('hands the engine false, not an empty list, when the ad switched captions off', async () => {
        claimed.job = jobWith({ captions: false });
        await runWorkerOnce();

        expect(captured.motionOptions).toHaveLength(1);
        // The engine draws no band for `false`; an empty array is read as "nobody asked" and falls
        // back to lifting each scene's sentence, which is the bug this pins.
        expect(captured.motionOptions[0].captions).toBe(false);
    });

    it('still hands the engine a caption list when the ad has captions on', async () => {
        claimed.job = jobWith({ captions: true });
        await runWorkerOnce();

        expect(captured.motionOptions).toHaveLength(1);
        expect(Array.isArray(captured.motionOptions[0].captions)).toBe(true);
    });
});

describe('a job queued on another copy of the motion engine', () => {
    it('is refused with both versions named, and nothing is drawn', async () => {
        claimed.job = jobWith({ motionEngineVersion: '0123456789abcdef' });
        await runWorkerOnce();

        expect(captured.motionOptions).toHaveLength(0);
        expect(failures.fail).toHaveBeenCalledTimes(1);
        const recorded = failures.fail.mock.calls[0] as unknown as [string, { code: string; message: string; retryable: boolean }];
        expect(recorded[1].code).toBe('MOTION_VERSION_MISMATCH');
        expect(recorded[1].message).toContain('0123456789abcdef');
        expect(recorded[1].message).toContain(MOTION_ENGINE_VERSION);
        expect(recorded[1].retryable).toBe(false);
    });

    it('is drawn, with the stale version named, when it carries the version immediately before', async () => {
        expect(MOTION_ENGINE_PREVIOUS_VERSION).not.toBeNull();
        claimed.job = jobWith({ motionEngineVersion: MOTION_ENGINE_PREVIOUS_VERSION as string });
        await runWorkerOnce();

        expect(captured.motionOptions).toHaveLength(1);
        // The harness's draw stub throws on purpose, so a job failure here is expected; what must not
        // appear is the version refusal, which is what this test exists to keep out of the way.
        const codes = (failures.fail.mock.calls as unknown as [string, { code?: string }][]).map((call) => call[1]?.code);
        expect(codes).not.toContain('MOTION_VERSION_MISMATCH');
    });

    it('keeps the shipped list honest, so a bump cannot quietly widen the tolerance', () => {
        const shipped = MOTION_ENGINE_SHIPPED_VERSIONS;
        expect(shipped.length).toBeGreaterThan(1);
        expect(shipped[shipped.length - 1]).toBe(MOTION_ENGINE_VERSION);
        expect(new Set(shipped).size).toBe(shipped.length);
        expect(MOTION_ENGINE_PREVIOUS_VERSION).toBe(shipped[shipped.length - 2]);
        expect(MOTION_ENGINE_PREVIOUS_VERSION).not.toBe(MOTION_ENGINE_VERSION);
    });

    it('names the previous version as stale and refuses anything older than it', () => {
        expect(motionVersionMismatch(MOTION_ENGINE_PREVIOUS_VERSION ?? undefined)).toBeNull();
        expect(motionVersionStale(MOTION_ENGINE_PREVIOUS_VERSION ?? undefined)).toContain(
            MOTION_ENGINE_PREVIOUS_VERSION as string
        );
        expect(motionVersionStale(MOTION_ENGINE_VERSION)).toBeNull();
        expect(motionVersionMismatch('0123456789abcdef')).not.toBeNull();
        expect(motionVersionStale('0123456789abcdef')).toBeNull();
    });

    it('is drawn when the job carries this worker version', async () => {
        claimed.job = jobWith({ motionEngineVersion: MOTION_ENGINE_VERSION });
        await runWorkerOnce();

        expect(captured.motionOptions).toHaveLength(1);
    });
});
