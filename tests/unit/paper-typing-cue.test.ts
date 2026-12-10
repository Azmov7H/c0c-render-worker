import { describe, expect, it } from 'vitest';

import { cueEventsForScene, type CueScene } from '../../src/modules/advertisements/scenes-cues';

/**
 * Ali asked for the quote on paper to sound like typing. The sheet types itself between two
 * narration words, so the strokes have to sit in that window and nowhere else, and there have to be
 * few enough of them to read as a typewriter rather than a rattle.
 */
const paperScene = (at: number, typeTo: number): CueScene => ({
    start: 10,
    end: 20,
    words: [
        ['one', 10.0, 10.4],
        ['two', 10.6, 11.0],
        ['three', 11.4, 11.8],
        ['four', 12.2, 12.6],
    ],
    components: [{ kind: 'paper', props: { text: 'الحقيقة لا تحتاج صوتاً عالياً.', at, typeTo } }],
});

describe('the quote on paper sounds like typing', () => {
    it('puts a stroke between the two words the sheet types between', () => {
        const cues = cueEventsForScene(paperScene(1, 3));
        const keys = cues.filter((cue) => cue.kind === 'key');
        expect(keys.length).toBeGreaterThan(4);
        for (const cue of keys) {
            expect(cue.at).toBeGreaterThanOrEqual(0.6 - 1e-6);
            expect(cue.at).toBeLessThanOrEqual(2.2 + 1e-6);
        }
    });

    it('holds the component\'s floor when the two words are close together', () => {
        const cues = cueEventsForScene(paperScene(1, 2));
        const keys = cues.filter((cue) => cue.kind === 'key');
        expect(Math.max(...keys.map((cue) => cue.at))).toBeGreaterThan(0.6 + 0.6);
    });

    it('does not rattle: at most two dozen strokes however long the window', () => {
        const cues = cueEventsForScene(paperScene(0, 3));
        expect(cues.filter((cue) => cue.kind === 'key').length).toBeLessThanOrEqual(24);
    });
});
