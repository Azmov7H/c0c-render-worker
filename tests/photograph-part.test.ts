import { describe, expect, it } from 'vitest';

import { photographPartFor } from '../src/modules/advertisements/scene-photograph-parts';

/**
 * The drawing a rejected photograph leaves behind.
 *
 * The fallback used to be a term chip, and type in a band is what the words-only guard refuses, so a
 * scene whose picture the gate rejected could never render. The reserve is a drawing chosen from the
 * sentence, and it has to be a part the engine actually draws.
 */
describe('the part a rejected photograph falls back to', () => {
    it('reads the sentence', () => {
        expect(photographPartFor('خمسة أشخاص ماتوا', ['أشخاص'])).toBe('person');
        expect(photographPartFor('ملفات التحقيق الرسمية', ['ملفات'])).toBe('book');
        expect(photographPartFor('شارع في سان فرانسيسكو', ['شارع'])).toBe('city');
    });

    it('draws something even when no word names a thing', () => {
        expect(photographPartFor('لازم نتكلم', ['لازم'])).toBe('chart');
        expect(photographPartFor('', [])).toBe('chart');
    });
});
