import { describe, expect, it } from 'vitest';

import { termChipText, TERM_CHIP_MAX_CHARS } from '../src/modules/advertisements/term-chip';

/**
 * The term chip's rule, in one place, tested once.
 *
 * Both engines call this function; neither carries its own copy. The two failures that matter are
 * here because they are the ones that go wrong silently: a chip that disappears when the captions
 * are switched off, and a chip that repeats the word already on the picture beside it.
 */
describe('the term chip rule', () => {
    it('is drawn when the captions are off, even though the narration says the word', () => {
        expect(termChipText('المريخ', 'كان في حياة على المريخ', false)).toBe('المريخ');
    });

    it('is refused when the caption on the picture already says it', () => {
        expect(termChipText('المريخ', 'كان في حياة على المريخ', true)).toBeNull();
        // Arabic spellings of one word: the article, the hamza, the ta marbuta, the kashida.
        expect(termChipText('مريخ', 'على المريخ الاحمر', true)).toBeNull();
        expect(termChipText('إنسان', 'كان انسان هناك', true)).toBeNull();
        expect(termChipText('حياة', 'الحيــاة قصيرة', true)).toBeNull();
        // A different word keeps the chip.
        expect(termChipText('المريخ', 'كان في حياة على الكوكب', true)).toBe('المريخ');
    });

    it('is a legal no-op when there is nothing to name', () => {
        expect(termChipText(undefined, 'أي كلام', true)).toBeNull();
        expect(termChipText(null, 'أي كلام', false)).toBeNull();
        expect(termChipText('   ', 'أي كلام', false)).toBeNull();
    });

    it('is cut to a label, because a chip that needs a sentence is a caption', () => {
        const long = 'ا'.repeat(40);
        expect(termChipText(long, '', false)).toHaveLength(TERM_CHIP_MAX_CHARS);
    });
});
