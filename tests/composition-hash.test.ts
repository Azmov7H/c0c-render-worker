/**
 * The app queues a job with a digest and this worker checks it before drawing a frame. The two
 * sides have to compute the same digest or every job fails COMPOSITION_CHANGED, which is exactly
 * what happened once the app started covering the video style in the hash and this worker did not.
 * These tests pin the agreement, and keep a job queued before the change renderable.
 */
import { createHash } from 'crypto';
import { describe, expect, it } from 'vitest';

import {
    compositionHash,
    compositionHashMatches,
} from '../src/modules/advertisements/composition-hash';
import {
    MOTION_SCHEMA_VERSION,
    PRESET_LIBRARY_VERSION,
    PROMPT_VERSION,
    stableStringify,
    type MotionProject,
} from '../src/modules/advertisements/motion.schema';

const motion: MotionProject = {
    schemaVersion: MOTION_SCHEMA_VERSION,
    presetLibraryVersion: PRESET_LIBRARY_VERSION,
    promptVersion: PROMPT_VERSION,
    seed: 'composition-hash',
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

/** What the app's queue writes: the style is part of the digest. */
const appDigest = (style: string): string =>
    createHash('sha256').update(`${style}:${stableStringify(motion)}`).digest('hex');

/** What this worker wrote before the style was part of the digest. */
const legacyDigest = (): string =>
    createHash('sha256').update(stableStringify(motion)).digest('hex');

describe('composition hash agreement', () => {
    it('computes the same digest the app computes, for every style', () => {
        for (const style of ['images', 'animation', 'hybrid']) {
            expect(compositionHash(motion, style)).toBe(appDigest(style));
            expect(compositionHashMatches(motion, appDigest(style), style)).toBe(true);
        }
    });

    it('treats a job with no recorded style as images', () => {
        expect(compositionHash(motion)).toBe(appDigest('images'));
        expect(compositionHashMatches(motion, appDigest('images'), undefined)).toBe(true);
    });

    it('keeps a job queued before the style was hashed renderable', () => {
        expect(compositionHashMatches(motion, legacyDigest(), 'images')).toBe(true);
    });

    it('refuses a job queued for a different style', () => {
        expect(compositionHashMatches(motion, appDigest('animation'), 'images')).toBe(false);
    });

    it('refuses a composition that changed after it was queued', () => {
        const changed: MotionProject = { ...motion, seed: 'changed' };
        expect(compositionHashMatches(changed, appDigest('images'), 'images')).toBe(false);
    });
});
