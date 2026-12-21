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

/** The gap that counts as a pause in the voice. One number, shared by the line rule and the cuts. */
export const CAPTION_PAUSE_SECONDS = 0.18;

export interface CaptionTimedWord {
    text: string;
    start: number;
    end: number;
}

/**
 * Groups words into caption-sized lines at the pauses in the voice.
 *
 * Punctuation cannot decide this. The narration we draw comes from speech recognition, and its word
 * timings carry no stops at all: on the December 92 s ad, 0 of 159 tokens had a comma, a full stop
 * or a question mark. A rule that looked for a stop therefore never fired once, and every line came
 * from the character budget, which is how a line ended up closing on `على` and reading as broken
 * Arabic. So a line now ends where the speaker paused: the longest gap between two words inside the
 * window wins, and the character budget only sets how far the window reaches.
 *
 * Two things the budget may never do: end a line on a connector or a preposition (`على`, `في`,
 * `من`, `و`, `اللي` and the like), and win over a real pause. When there is no pause in the window
 * the budget decides, stepping back off a connector first; a line with no pause in reach is the
 * honest fallback, not a phrase end.
 *
 * Self-contained on purpose: `captionGroupSource` ships this function's source text to the scenes
 * engine, so it may not close over anything here. Every constant it needs is inside the body, and
 * the budgets are default arguments, so 38 and 52 appear once, in that signature.
 */
export const captionLines = (
    words: ReadonlyArray<CaptionTimedWord>,
    budget = 38,
    // The number, never the constant. This function is stringified and shipped into the scenes
    // engine, and the build rewrites a module-level name here to `exports.CAPTION_PAUSE_SECONDS`,
    // which is undefined in the browser: the whole caption band then throws and disappears. That is
    // exactly what happened on the deployed preview, and the shipped-source test now catches it.
    minPause = 0.18,
    hardBudget = 52
): CaptionTimedWord[][] => {
    const connectors = [
        'على',
        'علي',
        'في',
        'من',
        'إلى',
        'الى',
        'إلي',
        'الي',
        'و',
        'اللي',
        'التي',
        'الذي',
        'عن',
        'مع',
        'بعد',
        'قبل',
        'أو',
        'او',
        'إن',
        'ان',
        'أن',
        'لكن',
        'ثم',
        'حتى',
        'بين',
        'خلال',
        'عند',
        'منذ',
        'حول',
        'ضد',
        'كي',
        'إلا',
        'الا',
    ];
    const clean = (value: string): string =>
        String(value ?? '')
            .replace(/[\u064B-\u0652\u0670\u0640]/gu, '')
            .replace(/[^\p{L}\p{N}]/gu, '')
            .toLowerCase();
    const endsOpen = (value: string): boolean => {
        const key = clean(value);
        return !!key && connectors.indexOf(key) >= 0;
    };
    const list = words.filter((word) => word && String(word.text ?? '').trim());
    const count = list.length;
    if (!count) return [];
    const width = (from: number, to: number): number => {
        let total = 0;
        for (let i = from; i <= to; i += 1) total += String(list[i].text).length + (i > from ? 1 : 0);
        return total;
    };
    const pauseAfter = (index: number): number => {
        if (index + 1 >= count) return 0;
        return Math.max(0, Number(list[index + 1].start) - Number(list[index].end));
    };
    const lines: CaptionTimedWord[][] = [];
    let i = 0;
    while (i < count) {
        if (i === count - 1) {
            lines.push([list[i]]);
            break;
        }
        // How far the character budget reaches from here.
        let soft = i;
        while (soft + 1 < count && width(i, soft + 1) <= budget) soft += 1;
        // A line needs at least two words before a pause can end it, unless the first word alone
        // already fills the budget.
        // A line normally needs two words before a pause may end it, but not when that would leave
        // no cut at all: two words with a pause between them are two lines.
        const first = soft > i + 1 ? i + 1 : i;
        let cut = -1;
        let best = -1;
        for (let k = first; k <= soft && k < count - 1; k += 1) {
            if (endsOpen(list[k].text)) continue;
            const pause = pauseAfter(k);
            if (pause >= minPause && pause > best) {
                best = pause;
                cut = k;
            }
        }
        // A tail too short to stand on its own is not a line, it is the end of this one: when
        // everything left fits the hard budget and nothing in it is a pause, take it rather than
        // leave a word or two stranded. A pause is never crossed to do it.
        let rest = i;
        while (rest + 1 < count && width(i, rest + 1) <= hardBudget) rest += 1;
        let paused = false;
        for (let k = i; k < rest; k += 1) if (pauseAfter(k) >= minPause) paused = true;
        if (rest === count - 1 && !paused && !endsOpen(list[rest].text)) {
            lines.push(list.slice(i, rest + 1));
            break;
        }
        if (cut < 0) {
            // No pause inside the budget: look past it, still for a pause, before giving up on one.
            let hard = soft;
            while (hard + 1 < count && width(i, hard + 1) <= hardBudget) hard += 1;
            for (let k = soft; k <= hard && k < count - 1; k += 1) {
                if (endsOpen(list[k].text)) continue;
                const pause = pauseAfter(k);
                if (pause >= minPause && pause > best) {
                    best = pause;
                    cut = k;
                }
            }
        }
        if (cut < 0) {
            // Nothing to hear: the budget decides, stepping back off a connector when it can.
            cut = soft;
            let guard = 0;
            while (cut > first && endsOpen(list[cut].text) && guard < 6) {
                cut -= 1;
                guard += 1;
            }
            if (endsOpen(list[cut].text)) cut = soft;
        }
        lines.push(list.slice(i, cut + 1));
        i = cut + 1;
    }
    // No line of one word. A lone word is a flash, not a caption: the voice pauses before "الأزرق",
    // the colour goes into a line of its own, and it lands a tenth of a second before the cut - so
    // the caption reads as a sentence that stops on a preposition, and the one word the sentence is
    // about is never on screen long enough to read. A one-word line borrows from a neighbour that
    // can spare a word, so "باللون" and "الأزرق" are shown together from the earlier of the two.
    for (let pass = 0; pass < lines.length; pass += 1) {
        let moved = false;
        for (let l = 0; l < lines.length; l += 1) {
            if (lines[l].length !== 1) continue;
            const prev = l > 0 ? lines[l - 1] : null;
            const next = l + 1 < lines.length ? lines[l + 1] : null;
            if (prev && prev.length >= 3) {
                const word = prev.pop();
                if (word) lines[l] = [word].concat(lines[l]);
                moved = true;
            } else if (next && next.length >= 3) {
                const word = next.shift();
                if (word) lines[l] = lines[l].concat([word]);
                moved = true;
            }
        }
        if (!moved) break;
    }
    return lines;
};

/**
 * The same rule for text with no timings to read, kept for the one caller that has none.
 *
 * The words are given equal spacing, so no gap ever looks like a pause and the character budget
 * decides, still stepping off a connector. Callers holding real word times must pass them to
 * `captionLines` instead: a budget line is a guess where a pause is the voice.
 */
export const captionWordGroups = (text: string, budget = 38): string[][] => {
    const words = String(text ?? '')
        .split(/\s+/)
        .filter(Boolean);
    const timed = words.map((word) => ({ text: word, start: 0, end: 0 }));
    return captionLines(timed, budget).map((line) => line.map((word) => word.text));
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
    `var CAPTION_PAUSE_SECONDS = ${CAPTION_PAUSE_SECONDS};\nvar captionLines = ${captionLines.toString()};`;
