import { describe, expect, it } from 'vitest';

import { SCENES_ENGINE_VERSION, SCENES_ENGINE_VERSION_HISTORY, scenesVersionMismatch } from '../src/modules/advertisements/scenes-version';

describe('the scenes version guard', () => {
    it('fails loudly when a constant it depends on is not exported', () => {
        // vitest does not fail on a named import that does not exist: the name is undefined at run
        // time, and an assertion that only passes it along succeeds. That is how this file spent a
        // night asserting the old tolerance against a constant that had been deleted. So the names
        // are asserted to exist here, with a message that says which one is missing.
        expect(SCENES_ENGINE_VERSION, 'SCENES_ENGINE_VERSION is not exported by scenes-version').toMatch(/^[0-9a-f]{16}$/);
        expect(
            Array.isArray(SCENES_ENGINE_VERSION_HISTORY),
            'SCENES_ENGINE_VERSION_HISTORY is not exported by scenes-version'
        ).toBe(true);
        expect(SCENES_ENGINE_VERSION_HISTORY[0]).toBe(SCENES_ENGINE_VERSION);
    });

    it('lets a job queued on this engine through', () => {
        expect(scenesVersionMismatch(SCENES_ENGINE_VERSION)).toBeNull();
    });

    it('lets an older job with no version through rather than breaking a render in flight', () => {
        expect(scenesVersionMismatch(undefined)).toBeNull();
    });

    it('refuses the version immediately before this one, which is the case the guard exists for', () => {
        // This test used to assert the opposite, and it passed on a constant that no longer existed:
        // an import of a missing name is undefined at run time, undefined is the "queued before the
        // field existed" case, and that returns null. The first assertion is the one that would have
        // caught it - the version it passes has to be a real, different version.
        const previous = SCENES_ENGINE_VERSION_HISTORY[1];
        expect(previous).toMatch(/^[0-9a-f]{16}$/);
        expect(previous).not.toBe(SCENES_ENGINE_VERSION);
        expect(scenesVersionMismatch(previous)).toContain(SCENES_ENGINE_VERSION);
    });

    it('refuses two versions back, which is real drift', () => {
        expect(scenesVersionMismatch('0123456789abcdef')).toContain('Bring the two repositories back into line');
    });

    it('names both versions when the job was queued on another copy', () => {
        const message = scenesVersionMismatch('0123456789abcdef');
        expect(message).toContain('0123456789abcdef');
        expect(message).toContain(SCENES_ENGINE_VERSION);
    });
});
