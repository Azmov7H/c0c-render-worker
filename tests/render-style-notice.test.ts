import { describe, expect, it } from 'vitest';

import { styleFallbackNotice } from '../src/modules/advertisements/render-style-notice';

/**
 * The silence is what cost us: a hybrid job completed, reported success, and drew the images
 * composition, and nothing anywhere said so. These tests pin the notice that breaks that silence,
 * and pin that it stays silent for the style that is supposed to draw the composition.
 */
describe('the style fallback notice', () => {
    it('says nothing when the job asked for the images style', () => {
        expect(styleFallbackNotice('images', false)).toBeNull();
        expect(styleFallbackNotice('images', true)).toBeNull();
    });

    it('treats a missing style as images, which is what every reader does', () => {
        expect(styleFallbackNotice(undefined, false)).toBeNull();
    });

    it('reports a hybrid job that drew the composition, naming the scenes project', () => {
        const notice = styleFallbackNotice('hybrid', true);

        expect(notice).not.toBeNull();
        expect(notice?.event).toBe('render_style_fallback');
        expect(notice?.videoStyle).toBe('hybrid');
        expect(notice?.drew).toBe('motion');
        expect(notice?.scenesProjectPresent).toBe(true);
        expect(notice?.reason).toContain('no scenes engine');
    });

    it('reports an animation job with no scenes project for the other reason', () => {
        const notice = styleFallbackNotice('animation', false);

        expect(notice?.videoStyle).toBe('animation');
        expect(notice?.scenesProjectPresent).toBe(false);
        expect(notice?.reason).toContain('no scenes project');
    });
});
