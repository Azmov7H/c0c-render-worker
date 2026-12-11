import { describe, expect, it } from 'vitest';

import { createHash } from 'crypto';

import {
    compositionHash,
    queuedCompositionMatches,
    scenesCompositionHash,
} from '../src/modules/advertisements/composition-hash';
import { stableStringify, type MotionProject } from '../src/modules/advertisements/motion.schema';

/** The digest this worker wrote before the style was part of the hash. */
const legacyDigest = (value: unknown): string =>
    createHash('sha256').update(stableStringify(value)).digest('hex');

/**
 * The app queues every job with the motion digest, and an animation or hybrid job also carries the
 * drawn scenes override. Comparing the scenes digest alone against that motion digest rejected
 * every drawn job seconds after it queued, before it drew a frame. These cases exist so a revert to
 * the single-digest comparison goes red.
 */
const motion = {
    schemaVersion: 'motion.v1',
    scenes: [
        { id: 'scene-1', durationSec: 4, layers: [] },
        { id: 'scene-2', durationSec: 4, layers: [] },
    ],
} as unknown as MotionProject;

const scenesProject = { version: 'scenes.v1', scenes: [{ id: 's1' }, { id: 's2' }] };

describe('queuedCompositionMatches', () => {
    it('accepts an images job with no override on the bare digest', () => {
        expect(queuedCompositionMatches(motion, undefined, compositionHash(motion), 'images')).toBe(true);
    });

    it('accepts an animation job that carries an override on the motion digest the app queued', () => {
        expect(
            queuedCompositionMatches(
                motion,
                scenesProject,
                compositionHash(motion, 'animation'),
                'animation'
            )
        ).toBe(true);
    });

    it('accepts an animation job queued with the override digest', () => {
        expect(
            queuedCompositionMatches(
                motion,
                scenesProject,
                scenesCompositionHash(scenesProject, 'animation'),
                'animation'
            )
        ).toBe(true);
    });

    it('still accepts a job queued before the style entered the hash', () => {
        expect(queuedCompositionMatches(motion, scenesProject, legacyDigest(motion), 'animation')).toBe(true);
    });

    it('rejects a job whose composition really changed', () => {
        const other = {
            ...motion,
            scenes: [{ id: 'scene-1', durationSec: 4, layers: [] }],
        } as unknown as MotionProject;
        expect(
            queuedCompositionMatches(other, scenesProject, compositionHash(motion, 'animation'), 'animation')
        ).toBe(false);
    });
});
