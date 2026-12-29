import { describe, expect, it } from 'vitest';

import { wordsOnlyReport } from '../src/modules/advertisements/render-validation';

/**
 * A scene that paints only words is reported, not fatal.
 *
 * It threw SCENE_WORDS_ONLY and ended the whole film, which is what took out the 26 Dec presses: one
 * scene with no picture, and a complete render thrown away. The reversal needs a test or it drifts back.
 */
describe('wordsOnlyReport', () => {
    it('never refuses the film', () => {
        const report = wordsOnlyReport([{ index: 0, atSec: 126.91, held: 'drew figure, and its photograph "detective files" was dropped by the gate' }]);
        expect(report.fatal).toBe(false);
        expect(report.lines).toHaveLength(1);
    });

    it('names the scene, the time and what it held', () => {
        const [line] = wordsOnlyReport([
            { index: 22, atSec: 108.91, held: 'drew nothing, and it has no photograph' },
        ]).lines;
        expect(line).toContain('scene 23');
        expect(line).toContain('108.91s');
        expect(line).toContain('drew nothing');
    });

    it('says nothing when every scene painted something', () => {
        expect(wordsOnlyReport([]).lines).toEqual([]);
    });
});
