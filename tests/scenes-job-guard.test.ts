import { describe, expect, it } from 'vitest';

import { scenesCompositionHash, scenesCompositionHashMatches } from '../src/modules/advertisements/composition-hash';
import { SCENES_ENGINE_VERSION, scenesVersionMismatch } from '../src/modules/advertisements/scenes-version';

// The guard has two jobs and only one of them was ever covered: the rejection of a job built for
// another engine, and the acceptance of a correctly built one. A guard that refuses everything passes
// a rejection test and breaks every render, which is exactly how #408 looked from the outside.
const project = {
    version: 'scenes.v1',
    language: 'ar',
    direction: 'rtl',
    topic: 'قاعدة بيانات',
    scenes: [
        {
            id: 's1',
            section: 'القصة',
            start: 0,
            end: 6,
            narration: 'كلمة واحدة',
            words: [['كلمة', 0, 3], ['واحدة', 3, 6]],
            components: [{ kind: 'kinetic', props: { size: 84, words: [{ text: 'كلمة', at: 0, accent: true }] } }],
        },
    ],
};

describe('a chunked animation job at the worker guard', () => {
    it('is accepted when the queue hashed the style it is drawn in', () => {
        const queued = scenesCompositionHash(project, 'animation');
        expect(scenesCompositionHashMatches(project, queued, 'animation')).toBe(true);
        // And only for that style: the same plan drawn as hybrid is a different video.
        expect(scenesCompositionHashMatches(project, queued, 'hybrid')).toBe(false);
    });

    it('is accepted when the queue hashed it for the style it is drawn in, hybrid included', () => {
        const queued = scenesCompositionHash(project, 'hybrid');
        expect(scenesCompositionHashMatches(project, queued, 'hybrid')).toBe(true);
    });

    it('is refused when the queue hashed it without the style, which was #408', () => {
        const bare = scenesCompositionHash(project);
        expect(scenesCompositionHashMatches(project, bare, 'animation')).toBe(false);
    });

    it('passes the engine version guard for the version both repositories carry', () => {
        expect(scenesVersionMismatch(SCENES_ENGINE_VERSION)).toBeNull();
        // Absent means queued before the field existed: drawn, not failed.
        expect(scenesVersionMismatch(undefined)).toBeNull();
        expect(scenesVersionMismatch('0000000000000000')).toContain(SCENES_ENGINE_VERSION);
    });
});
