/**
 * What an alignment costs, and how long a render is willing to wait for one.
 *
 * The decode rate comes from fixtures/asr/bench-result.json, measured on the GitHub runner the
 * worker drains on: 345-430 s of decode for a 346 s narration (1.00-1.24x realtime), about 7 s to
 * restore the 489 MB q8 weights, about 10 s to load them. The rate below is the worst measured,
 * rounded up.
 *
 * The startup is measured, not guessed. On the first live narration through the whole chain (ad
 * 6b1ba1a81b2e1d56bdb89d82, 50.85 s, 104 words, coverage 1, run 48740247688) the dispatch was
 * created at 07:54:55, the model cache was restored and the alignment step began at 07:55:57, and
 * the words were measured at 07:57:03: 62 s from the click to a worker ready to decode, and 128 s
 * end to end. This model predicts 128.6 s for that narration, which is the whole reason to trust it
 * on the next one. An earlier 20 s startup was a guess that made the rule promise waits it could
 * not keep.
 *
 * The ceiling is a product decision, not a measurement: past four minutes of waiting the render
 * stops waiting, draws with the estimate it already had, and says so in the result. At this rate
 * that is narrations up to about three minutes.
 */
export const ALIGN_DECODE_RATE = 1.25;
export const ALIGN_STARTUP_MS = 65_000;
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

/** The longest narration that fits the wait ceiling, in seconds: 140 at these numbers. */
export const ALIGNMENT_CEILING_SEC = Math.floor((ALIGNMENT_WAIT_CEILING_MS - ALIGN_STARTUP_MS) / (1000 * ALIGN_DECODE_RATE));

/** Whether a render should wait for this narration's alignment instead of drawing with the estimate. */
export const waitsForAlignment = (audioSec: number): boolean => expectedAlignmentMs(audioSec) <= ALIGNMENT_WAIT_CEILING_MS;

/** Whether the aligner can be asked for this narration at all, inside its own budget. */
export const alignmentFitsBudget = (audioSec: number): boolean => expectedAlignmentMs(audioSec) <= ALIGNMENT_BUDGET_MS;
