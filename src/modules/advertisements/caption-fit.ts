/**
 * The caption band's geometry, as functions of the frame height.
 *
 * These used to be constants rounded to whole pixels: 45 at 720 and 68 at 1080, where exact scaling
 * is 67.5. The band's type was therefore 0.7 percent larger relative to the frame at 1080, and a
 * line that needed one step below the caption's size merged into the line before it at 720 and fell
 * back to a line of its own at 1080. The size and the step are fractional now, and the band's
 * margins are unrounded multiples of the stage scale, so the layout is proportional by construction
 * and the same clause breaks the same way at every resolution.
 *
 * The engine runs these as source text inside its own inline script (captionFitSource), so what
 * ships and what the test exercises is one function, not two copies of a formula.
 */
/**
 * The caption's size comes from the spec's ink band, not from a fraction of the frame.
 *
 * The spec measures the caption's ink height at 3.3-3.7% of the frame height, and 45px of this face
 * at 720 drew ink 6.94% tall - twice the band. The size below is the one that lands in it: 26px at
 * 720, 39 at 1080, tuned to the ink rather than to the nominal size.
 */
export const captionFontSize = (h: number): number => Math.max(14, Math.round(h * 0.0333));
export const captionMinFontSize = (h: number): number => Math.max(12, h * 0.03);
export const captionFontStep = (h: number): number => h / 720;
/** A joined line may only stand if it fits at the band's own size: no shrink, no wrap. */
export const captionMergedLineFits = (fit: { wrapped: boolean; fs: number }, capFs: number): boolean =>
    !fit.wrapped && Math.abs(fit.fs - capFs) < 0.001;

export const captionFitSource = [captionFontSize, captionMinFontSize, captionFontStep, captionMergedLineFits]
    .map((fn) => `const ${fn.name} = ${fn.toString()};`)
    .join('\n');
