import { describe, expect, it } from 'vitest';

import { SCENES_ENGINE_VERSION, SCENES_ENGINE_VERSION_PREVIOUS, scenesVersionMismatch } from '../src/modules/advertisements/scenes-version';

describe('the scenes version guard', () => {
    it('lets a job queued on this engine through', () => {
        expect(scenesVersionMismatch(SCENES_ENGINE_VERSION)).toBeNull();
    });

    it('lets an older job with no version through rather than breaking a render in flight', () => {
        expect(scenesVersionMismatch(undefined)).toBeNull();
    });

    it('lets one version back through, because the two repositories deploy separately', () => {
        // A job queued by the newer API meets the older worker for a few minutes. Killing it there
        // with a message nobody can act on is worse than drawing it with the copy it was queued on.
        expect(scenesVersionMismatch(SCENES_ENGINE_VERSION_PREVIOUS)).toBeNull();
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
