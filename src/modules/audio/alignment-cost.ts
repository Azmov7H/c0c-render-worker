/**
 * What an alignment costs, and how long a render is willing to wait for one.
 *
 * Every number here comes from fixtures/asr/bench-result.json, measured on the GitHub runner the
 * worker drains on: 345-430 s of decode for a 346 s narration (1.00-1.24x realtime), about 7 s to
 * restore the 489 MB q8 weights, about 10 s to load them. The rate below is the worst measured,
 * rounded up, and the startup is the two fixed costs with slack - a narration that looks like it
 * fits and then does not is a person watching a progress line that never moves.
 *
 * The ceiling is a product decision, not a measurement: past four minutes of waiting the render
 * stops waiting, draws with the estimate it already had, and says so in the result. At this rate
 * that is narrations up to about three minutes.
 */
export const ALIGN_DECODE_RATE = 1.25;
export const ALIGN_STARTUP_MS = 20_000;
export const ALIGNMENT_WAIT_CEILING_MS = 240_000;
/** The child's own ceiling, from the design: nothing waits on a decode longer than this. */
export const ALIGNMENT_BUDGET_MS = 600_000;
/**
 * The memory the decode is allowed to reach before it stops itself.
 *
 * The model held 10.3 to 10.7 GB on a 346 s narration, and the runner that drains has 16 GB shared
 * with everything else in the job. A decode that grows past this is stopped by name, because the
 * alternative is the runner's OOM killer taking the whole job and the person seeing a render that
 * vanished. The windows are decoded one at a time, so the growth this catches is the unexpected kind.
 */
export const ALIGN_MEMORY_CEILING_MB = 12_000;

/** The named reason a narration is too long to align inside that budget. */
export const ALIGNMENT_BUDGET_EXCEEDED = 'ALIGNMENT_BUDGET_EXCEEDED';

export const expectedAlignmentMs = (audioSec: number): number =>
    Math.round(Math.max(0, audioSec) * 1000 * ALIGN_DECODE_RATE + ALIGN_STARTUP_MS);

/** The longest narration that fits the wait ceiling, in seconds: 176 at these numbers. */
export const ALIGNMENT_CEILING_SEC = Math.floor((ALIGNMENT_WAIT_CEILING_MS - ALIGN_STARTUP_MS) / (1000 * ALIGN_DECODE_RATE));

/** Whether a render should wait for this narration's alignment instead of drawing with the estimate. */
export const waitsForAlignment = (audioSec: number): boolean => expectedAlignmentMs(audioSec) <= ALIGNMENT_WAIT_CEILING_MS;

/** Whether the aligner can be asked for this narration at all, inside its own budget. */
export const alignmentFitsBudget = (audioSec: number): boolean => expectedAlignmentMs(audioSec) <= ALIGNMENT_BUDGET_MS;
