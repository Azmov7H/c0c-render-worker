import { describe, expect, it } from 'vitest';

import { assertDistinctChunkIndexes, scenesMergePlan } from '../src/modules/advertisements/merge-window';

const scenes = (ids: string[], each = 3) => ids.map((id, i) => ({ id, start: i * each, end: (i + 1) * each }));

describe('the merge plan', () => {
    it('sums contiguous scenes windows and puts the boundaries on the joined clock', () => {
        const plan = scenesMergePlan([
            { index: 1, scenesOverride: { scenes: scenes(['c', 'd']), sceneTotal: 4 } },
            { index: 0, scenesOverride: { scenes: scenes(['a', 'b']), sceneTotal: 4 } },
        ]);
        expect(plan?.totalSec).toBe(12);
        expect(plan?.boundariesSec).toEqual([3, 6, 9]);
    });

    it('falls back for motion chunks, which carry no windows', () => {
        expect(scenesMergePlan([{ index: 0 }, { index: 1 }])).toBeNull();
        expect(scenesMergePlan([{ index: 0, scenesOverride: { scenes: scenes(['a']) } }, { index: 1 }])).toBeNull();
    });

    it('falls back when every chunk carries the whole plan, rather than summing it once per chunk', () => {
        const whole = { scenes: scenes(['a', 'b', 'c', 'd']), sceneTotal: 4 };
        expect(scenesMergePlan([{ index: 0, scenesOverride: whole }, { index: 1, scenesOverride: whole }])).toBeNull();
    });

    it('falls back on nothing at all instead of returning a zero', () => {
        expect(scenesMergePlan([])).toBeNull();
        expect(scenesMergePlan([{ index: 0, scenesOverride: { scenes: [{ id: 'a', end: 0 }] } }])).toBeNull();
    });
});

describe('duplicate chunk indexes', () => {
    it('are refused before the concat, because a sum would let a repeated window pass', () => {
        expect(() => assertDistinctChunkIndexes([0, 1, 1])).toThrow(/Chunk 1/);
        expect(() => assertDistinctChunkIndexes([0, 1, 2])).not.toThrow();
    });
});

import { mergedDrawnWith } from '../src/modules/advertisements/merge-window';

describe('what the merged video was drawn with', () => {
    it('is scenes when every chunk drew scenes', () => {
        expect(mergedDrawnWith([{ drawnWith: 'scenes' }, { drawnWith: 'scenes' }], true)).toEqual({ drawnWith: 'scenes' });
    });
    it('is motion with the reason when any chunk fell back', () => {
        expect(
            mergedDrawnWith([{ drawnWith: 'scenes' }, { drawnWith: 'motion', drawFallbackReason: 'no usable scenes project' }], true)
        ).toEqual({ drawnWith: 'motion', drawFallbackReason: 'no usable scenes project' });
    });
    it('is motion, never empty, when the chunks say nothing and carry no windows', () => {
        expect(mergedDrawnWith([undefined, undefined], false)).toEqual({ drawnWith: 'motion' });
        expect(mergedDrawnWith([undefined], true)).toEqual({ drawnWith: 'scenes' });
    });
});
