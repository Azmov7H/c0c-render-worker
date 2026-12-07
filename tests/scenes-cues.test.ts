import { describe, expect, it } from 'vitest';

import { cueEventsForScene, MARK_DELAY, TYPING_SECONDS } from '../src/modules/advertisements/scenes-cues';

const words = (times: number[]): Array<[string, number, number]> => times.map((t, i) => [`w${i}`, t, t + 0.3]);
const scene = (components: Array<{ kind: string; props: Record<string, any> }>, times = [0, 1, 2, 3, 4, 5]) => ({
    start: 0, end: 6, words: words(times), components,
});

describe('scene cues land on what the viewer can see', () => {
    it('types a key cue across the typing window and stops at its end', () => {
        const cues = cueEventsForScene(scene([{ kind: 'terminal', props: { at: 0, command: 'npx avyra build', output: ['a'] } }]));
        const keys = cues.filter((c) => c.kind === 'key');
        expect(keys.length).toBeGreaterThan(10);
        expect(keys[0].at).toBeCloseTo(0, 5);
        expect(keys[keys.length - 1].at).toBeLessThan(TYPING_SECONDS);
        expect(keys[keys.length - 1].at).toBeGreaterThan(TYPING_SECONDS - 0.06);
    });

    it('feeds one cue per printed line, and no line before the typing ends', () => {
        const cues = cueEventsForScene(
            scene([{ kind: 'terminal', props: { at: 0, command: 'x', output: ['one', 'two', 'three', 'four'] } }])
        );
        const feeds = cues.filter((c) => c.kind === 'feed').map((c) => c.at);
        expect(feeds).toHaveLength(4);
        expect(feeds[0]).toBeGreaterThanOrEqual(0.85);
        for (let i = 1; i < feeds.length; i += 1) expect(feeds[i]).toBeGreaterThan(feeds[i - 1]);
    });

    it('puts the error thunk on the marked line, not on the word that names it', () => {
        const cues = cueEventsForScene(
            scene([{ kind: 'codeerror', props: { at: 3, typeFrom: 0, typeTo: 2, lines: [], error: 'x', failLine: 2 } }])
        );
        const thunk = cues.find((c) => c.kind === 'thunk');
        expect(thunk).toBeDefined();
        expect(thunk!.at).toBeCloseTo(3 + MARK_DELAY, 5);
    });

    it('feeds a receipt once per printed line and once for the total', () => {
        const cues = cueEventsForScene(
            scene([{ kind: 'receipt', props: { at: 0, shop: 's', items: [{ label: 'a', value: '1' }, { label: 'b', value: '2' }], total: { label: 't', value: '3' } } }])
        );
        expect(cues.filter((c) => c.kind === 'feed')).toHaveLength(3);
    });

    it('gives a stamp a thunk on the beat its impact settles', () => {
        const cues = cueEventsForScene(scene([{ kind: 'newspaper', props: { at: 0, stamp: 'x', stampAt: 4 } }]));
        const thunk = cues.find((c) => c.kind === 'thunk');
        expect(thunk!.at).toBeCloseTo(4 + MARK_DELAY, 5);
    });
});
