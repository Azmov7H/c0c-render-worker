/**
 * A scenes chunk is pinned by its plan, not by the motion timeline.
 *
 * The API queues a scenes chunk with a digest over that chunk's scenes project, and the worker used
 * to compare it with a digest over the motion composition. The two can never agree, so every chunk
 * of a hybrid or animation render failed with COMPOSITION_CHANGED before drawing a frame. This pins
 * the rule: the scenes digest matches the plan it was queued with, in the style the job carries, and
 * a motion digest never stands in for it.
 */
import { describe, expect, it } from 'vitest';

import {
    compositionHashMatches,
    scenesCompositionHash,
    scenesCompositionHashMatches,
} from '../src/modules/advertisements/composition-hash';

const plan = {
    version: 'scenes.v1',
    language: 'ar',
    direction: 'rtl',
    topic: 'مفاعل RBMK',
    theme: { background: '#120E18', surface: '#1B1522', text: '#FFF7ED', accent: '#E76F51' },
    scenes: [
        { id: 's1', durationSec: 6, title: 'الاختبار', components: [{ kind: 'screen', props: {} }] },
        { id: 's2', durationSec: 7, title: 'الانفجار', components: [{ kind: 'paper', props: {} }] },
    ],
};

const motion = {
    version: 'motion.v1',
    totalDurationSec: 13,
    scenes: [{ sceneId: 's1', durationSec: 13, layers: [] }],
} as unknown as Parameters<typeof compositionHashMatches>[0];

describe('scenes composition hash', () => {
    it('matches the plan the app queued, in the style the job carries', () => {
        for (const style of ['hybrid', 'animation']) {
            const queued = scenesCompositionHash(plan, style);
            expect(scenesCompositionHashMatches(plan, queued, style)).toBe(true);
            // The other style draws a different video, so its digest must not pass.
            const other = style === 'hybrid' ? 'animation' : 'hybrid';
            expect(scenesCompositionHashMatches(plan, queued, other)).toBe(false);
        }
    });

    it('is not a motion digest, which is why the old check failed every scenes chunk', () => {
        const queued = scenesCompositionHash(plan, 'hybrid');
        expect(compositionHashMatches(motion, queued, 'hybrid')).toBe(false);
        expect(scenesCompositionHashMatches(motion, queued, 'hybrid')).toBe(false);
    });

    it('changes when the plan changes, so a stale chunk is caught', () => {
        const queued = scenesCompositionHash(plan, 'hybrid');
        const edited = { ...plan, scenes: [...plan.scenes.slice(0, 1)] };
        expect(scenesCompositionHashMatches(edited, queued, 'hybrid')).toBe(false);
    });
});
