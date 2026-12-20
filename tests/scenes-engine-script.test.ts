import { describe, expect, it } from 'vitest';

import { SCENES_ENGINE_JS } from '../src/modules/advertisements/scenes-engine-assets';

/**
 * The engine is not shipped as this file: it is a template literal, and what the browser runs is the
 * string it produces. That difference has bitten twice in one evening. A control-character escape
 * written as \u0000 became a raw byte in the emitted script and the page never signalled ready; a
 * strip pattern written with \s collapsed to the letter s and silently stopped matching. Neither is
 * visible in the file that was edited, and neither could be caught by reading it. These assertions
 * run against the emitted string, which is what the renderer actually receives.
 */
describe('the emitted engine script', () => {
    it('parses as JavaScript', () => {
        expect(SCENES_ENGINE_JS.length).toBeGreaterThan(1000);
        expect(() => new Function(SCENES_ENGINE_JS)).not.toThrow();
    });

    it('carries no raw control characters', () => {
        // Tab, newline and carriage return are the only ones a source file may contain.
        expect(SCENES_ENGINE_JS).not.toMatch(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/);
    });

    it('keeps the credit label in Arabic and drops the provider\'s English one', () => {
        expect(SCENES_ENGINE_JS).toContain('\u0635\u0648\u0631\u0629 \u062a\u0648\u0636\u064a\u062d\u064a\u0629: ');
        const pattern = /\.replace\(\/\^\(\?:illustrative\|stock\|source\|file\) photo:\[ \]\*\/i, ''\)/;
        expect(SCENES_ENGINE_JS).toMatch(pattern);
        const strip = /^(?:illustrative|stock|source|file) photo:[ ]*/i;
        expect('Illustrative photo: Luke Jones / Unsplash'.replace(strip, '')).toBe('Luke Jones / Unsplash');
        expect('Luke Jones / Unsplash'.replace(strip, '')).toBe('Luke Jones / Unsplash');
    });
});
