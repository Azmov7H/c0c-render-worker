import { describe, expect, it } from 'vitest';

import { captionWordGroups } from '../src/modules/advertisements/motion-engine';

describe('caption lines break at phrases', () => {
    it('ends a line on a comma rather than on the word that filled the budget', () => {
        const lines = captionWordGroups('قديمة، وكأنها تبحث عن نقطة اتصال بين الماضي والحاضر.');
        expect(lines[0].join(' ')).toBe('قديمة،');
    });

    it('keeps a clause with no phrase end inside the budget', () => {
        const lines = captionWordGroups('ثم ينتقل المشهد إلى نافذة حاسوب تعرض صفحة جريدة قديمة وكأنها تبحث');
        for (const line of lines.slice(0, -1)) expect(line.join(' ').length).toBeLessThanOrEqual(38);
    });

    it('never drops or reorders a word', () => {
        const text = 'ثم ينتقل المشهد إلى نافذة حاسوب تعرض صفحة جريدة قديمة، وكأنها تبحث عن نقطة اتصال.';
        const words = text.split(/\s+/);
        expect(captionWordGroups(text).flat()).toEqual(words);
    });
});
