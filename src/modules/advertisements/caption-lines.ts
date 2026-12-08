/**
 * One caption line rule, for every renderer that draws captions.
 *
 * Two engines draw captions here: the motion engine (`renderMotionHtml`) and the scenes engine
 * (`renderScenesHtml`). Both have to answer "where does a caption line end", and the December
 * regressions came from two lists of one thing, so the rule is written once, in this file. The
 * motion engine imports the function. The scenes engine is a string of JavaScript with no module
 * system, so it is handed this same function's own source (`captionGroupSource`) and calls it.
 * One rule, printed twice at build time, never a second copy to keep in step.
 */

/**
 * Groups words into caption-sized lines by phrase, then by budget.
 *
 * A line ends where the sentence pauses: the budget alone put a boundary in the middle of a clause,
 * so a caption stopped mid-sentence in the render while the rest of it appeared on the next line.
 * A clause with no phrase end inside it still has to be cut by the budget, which is the honest
 * fallback; nothing else splits a line.
 *
 * Self-contained on purpose: `captionGroupSource` ships this function's source text to the scenes
 * engine, so it may not close over anything here. The budget is a default argument for the same
 * reason, and 38 characters appears once, in that default.
 */
export const captionWordGroups = (text: string, budget = 38): string[][] => {
    const phraseEnd = /[،,.:;!?؟…]$/u;
    const words = String(text ?? '')
        .split(/\s+/)
        .filter(Boolean);
    const clauses: string[][] = [];
    let clause: string[] = [];
    for (const word of words) {
        clause.push(word);
        if (phraseEnd.test(word)) {
            clauses.push(clause);
            clause = [];
        }
    }
    if (clause.length) clauses.push(clause);
    const lines: string[][] = [];
    for (const phrase of clauses) {
        let line: string[] = [];
        for (const word of phrase) {
            if (line.length && line.join(' ').length + 1 + word.length > budget) {
                lines.push(line);
                line = [word];
            } else {
                line.push(word);
            }
        }
        if (line.length) lines.push(line);
    }
    return lines;
};

/** A word stripped to what two spellings of it share, so a token and a caption word can be matched. */
export const wordKey = (value: string): string =>
    value
        .replace(/[\u064B-\u0652\u0670\u0640]/gu, '')
        .replace(/[^\p{L}\p{N}]/gu, '')
        .toLowerCase();

/**
 * The same rule as JavaScript source, for the scenes engine's inline script.
 *
 * Built from the function above rather than written out again, so a change to the rule reaches both
 * engines and there is nothing to keep in step.
 */
export const captionGroupSource = (): string =>
    `var captionWordGroups = ${captionWordGroups.toString()};`;
