import { describe, expect, it } from 'vitest';

import {
    ALIGNMENT_BUDGET_EXCEEDED,
    ALIGNMENT_BUDGET_MS,
    ALIGNMENT_CEILING_SEC,
    ALIGNMENT_WAIT_CEILING_MS,
    alignmentFitsBudget,
    expectedAlignmentMs,
    waitsForAlignment,
} from '../src/modules/audio/alignment-cost';

/**
 * The numbers behind the wait decision, from the bench the runner produced: 345-430 s of decode for a
 * 346 s narration, ~7 s to restore the cache and ~10 s to load the weights.
 */
describe('what an alignment costs', () => {
    it('expects the bench narration to take about the 430 s it took', () => {
        // 346 s at the worst measured rate plus startup: 452.5 s, against 430 s measured.
        expect(expectedAlignmentMs(346)).toBe(452_500);
        expect(expectedAlignmentMs(0)).toBe(20_000);
    });

    it('waits up to about three minutes of narration and no longer', () => {
        expect(ALIGNMENT_CEILING_SEC).toBe(176);
        expect(waitsForAlignment(ALIGNMENT_CEILING_SEC)).toBe(true);
        expect(waitsForAlignment(ALIGNMENT_CEILING_SEC + 1)).toBe(false);
        // The ceiling is four minutes of waiting, which is what the person is told to expect.
        expect(ALIGNMENT_WAIT_CEILING_MS).toBe(240_000);
    });

    it('refuses a narration the child could not finish inside its own budget', () => {
        expect(alignmentFitsBudget(464)).toBe(true);
        expect(alignmentFitsBudget(465)).toBe(false);
        expect(ALIGNMENT_BUDGET_MS).toBe(600_000);
        expect(ALIGNMENT_BUDGET_EXCEEDED).toBe('ALIGNMENT_BUDGET_EXCEEDED');
    });
});
