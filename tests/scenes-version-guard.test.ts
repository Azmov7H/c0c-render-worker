import { describe, expect, it } from 'vitest';

import { SCENES_ENGINE_VERSION, scenesVersionMismatch } from '../src/modules/advertisements/scenes-version';

describe('the scenes version guard', () => {
    it('lets a job queued on this engine through', () => {
        expect(scenesVersionMismatch(SCENES_ENGINE_VERSION)).toBeNull();
    });

    it('lets an older job with no version through rather than breaking a render in flight', () => {
        expect(scenesVersionMismatch(undefined)).toBeNull();
    });

    it('names both versions when the job was queued on another copy', () => {
        const message = scenesVersionMismatch('0123456789abcdef');
        expect(message).toContain('0123456789abcdef');
        expect(message).toContain(SCENES_ENGINE_VERSION);
    });
});
