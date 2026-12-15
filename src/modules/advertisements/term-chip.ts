/**
 * The term chip's one rule, shared by both engines.
 *
 * A chip is one short label on the picture: the concept the scene is about, not the narration's
 * words. It is drawn whether the captions are on or off, because it is not a caption. It is refused
 * on a scene with nothing to name, and refused when the caption on the picture already says its
 * word - the duplication that was taken out of the frame must not come back through the chip.
 *
 * This lives in one file both engines import rather than in each engine's drawing code: two copies
 * of a rule is how the caption band and the composition hash drifted apart in December. The engines
 * differ in where they put the pill, not in whether it is legal.
 */

/** The same word written two ways: the article, the hamza forms, the tashkeel and the kashida. */
export const normalizeTerm = (value: string): string =>
    String(value ?? '')
        .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
        .replace(/[\u0623\u0625\u0622]/g, '\u0627')
        .replace(/\u0649/g, '\u064A')
        .replace(/\u0629/g, '\u0647')
        .replace(/^\u0627\u0644/, '')
        .replace(/\s+/g, ' ')
        .trim();

/** A chip is a label: 24 characters is the ceiling, whatever the plan asked for. */
export const TERM_CHIP_MAX_CHARS = 24;

/**
 * The text the frame draws, or null when it must draw nothing.
 *
 * `captionText` is what the caption says on the picture during this scene, not the narration: with
 * the captions off nothing is on screen, so a chip cannot duplicate anything and it is drawn.
 */
export const termChipText = (
    term: string | null | undefined,
    captionText: string,
    captionsOn: boolean
): string | null => {
    const label = String(term ?? '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, TERM_CHIP_MAX_CHARS)
        .trim();
    if (!label) return null;
    if (!captionsOn) return label;
    const wanted = normalizeTerm(label);
    if (!wanted) return null;
    return normalizeTerm(captionText).includes(wanted) ? null : label;
};
