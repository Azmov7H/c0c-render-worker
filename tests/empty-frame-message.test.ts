import { describe, expect, it } from 'vitest';

import { emptyFrameMessage } from '../src/modules/advertisements/render-validation';

describe('the empty-frame refusal', () => {
    const boundaries = [0.15, 4.97, 9.27, 12.61, 17.23, 21.73];

    it('names the scene and what was missing, not just a time', () => {
        const message = emptyFrameMessage({ startSec: 12.5, seconds: 1 }, boundaries);
        expect(message).toContain('12.50s');
        expect(message).toContain('scene 3');
        expect(message).toContain('9.27s-12.61s');
        expect(message).toContain('no drawing, no photograph and no words');
    });

    it('still says something useful when the caller passes no boundaries', () => {
        const message = emptyFrameMessage({ startSec: 3.2, seconds: 1.2 });
        expect(message).toContain('3.20s');
        expect(message).not.toContain('scene');
    });
});
