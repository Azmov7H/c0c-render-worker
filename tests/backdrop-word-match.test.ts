import { describe, expect, it } from 'vitest';

import { backdropScore } from '../src/modules/advertisements/scene-backdrops';

/**
 * A photograph is chosen by the words in its description, and it has to be that word.
 *
 * Matching on substrings put a picture of workers behind a scene about years on 17 Dec, because عام
 * sits inside عامل. The same defect drew a clock over the word عامل on a board. Whole words only.
 */
describe('the words a photograph is matched on', () => {
    const hit = { alt: 'عمال يبنون الهرم', tags: ['بناء'] };

    it('does not score a worker for a query about years', () => {
        expect(backdropScore('عام', hit)).toBe(0);
    });

    it('scores the word the picture actually carries', () => {
        expect(backdropScore('عمال', hit)).toBe(1);
        expect(backdropScore('الهرم عمال', hit)).toBe(2);
    });

    it('still refuses to judge a picture that came with no description', () => {
        expect(backdropScore('عمال', { alt: '' })).toBe(-1);
    });
});
