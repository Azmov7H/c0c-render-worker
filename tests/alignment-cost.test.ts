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
    it('predicts the live narration it was calibrated on, and errs long on the bench one', () => {
        // The live run: 50.85 s at 1.25x plus a 65 s measured startup = 128.6 s, against 128 s
        // measured end to end. The bench narration is predicted at 497.5 s against 430 s measured,
        // because its startup was amortised over 346 s - erring long is the direction a wait rule
        // should err in, since a bar that finishes early costs nothing and one that stalls costs
        // trust.
        expect(expectedAlignmentMs(50.85)).toBe(128_563);
        expect(expectedAlignmentMs(346)).toBe(497_500);
        expect(expectedAlignmentMs(0)).toBe(65_000);
    });

    it('waits up to about three minutes of narration and no longer', () => {
        expect(ALIGNMENT_CEILING_SEC).toBe(140);
        expect(waitsForAlignment(ALIGNMENT_CEILING_SEC)).toBe(true);
        expect(waitsForAlignment(ALIGNMENT_CEILING_SEC + 1)).toBe(false);
        // The ceiling is four minutes of waiting, which is what the person is told to expect.
        expect(ALIGNMENT_WAIT_CEILING_MS).toBe(240_000);
    });

    it('refuses a narration the child could not finish inside its own budget', () => {
        expect(alignmentFitsBudget(428)).toBe(true);
        expect(alignmentFitsBudget(429)).toBe(false);
        expect(ALIGNMENT_BUDGET_MS).toBe(600_000);
        expect(ALIGNMENT_BUDGET_EXCEEDED).toBe('ALIGNMENT_BUDGET_EXCEEDED');
    });
});
