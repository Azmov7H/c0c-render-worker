/**
 * Put the narration's own clock on the script.
 *
 * The voice provider returns audio and nothing else: no word times, no sentence times. The scene
 * plan then has to guess where a word falls, and a guess spread across an eighty second section is
 * seconds out by the middle of it, because the speaker does not hold one rate.
 *
 * A transcriber does know where the words are. It does not need to be accurate about *what* it heard:
 * the script is known, so the transcript only has to be close enough to line up against it. That
 * alignment is what this module does. Every script word takes the time of the transcript word it
 * matched; a run of script words the transcript mangled is interpolated between its two matched
 * neighbours, which are a few words away at most, and every such run is reported so a caller can
 * see exactly where the times were guessed rather than measured.
 *
 * Nothing here calls a model: it is the alignment, and it is the part worth testing.
 */

export interface TranscriptWord {
    text: string;
    startSec: number;
    endSec: number;
}

export interface ScriptWordTime {
    text: string;
    startSec: number;
    endSec: number;
    /** `transcript` when the transcriber placed this word, `interpolated` when it fell in a gap. */
    source: 'transcript' | 'interpolated';
}

export interface AlignmentGap {
    /** Index of the first script word that had to be interpolated. */
    fromWord: number;
    words: number;
    fromSec: number;
    toSec: number;
}

export interface ScriptAlignment {
    words: ScriptWordTime[];
    /** Matched script words over total script words, 0 to 1. */
    coverage: number;
    gaps: AlignmentGap[];
    matched: number;
    total: number;
}

/** Comparable form of a word: no diacritics, no punctuation, and the letter forms Arabic writes either way. */
export const normalizeWord = (text: string): string =>
    String(text ?? '')
        .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
        .replace(/[أإآٱ]/g, 'ا')
        .replace(/ى/g, 'ي')
        .replace(/ة/g, 'ه')
        .replace(/[^\u0621-\u064Aa-zA-Z0-9]/g, '')
        .toLowerCase();

const levenshtein = (a: string, b: string): number => {
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;
    let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
    for (let i = 1; i <= a.length; i += 1) {
        const current = [i];
        for (let j = 1; j <= b.length; j += 1) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
        }
        previous = current;
    }
    return previous[b.length];
};

/**
 * Are these the same word, allowing for a transcriber that mishears it?
 *
 * Arabic is written with the short vowels missing, so a misheard word is usually one or two letters
 * out (`ضو` heard as `دو`). A single edit on a word of three letters or more is accepted; anything
 * further is treated as a different word, which is what makes the coverage number mean something.
 */
export const wordsMatch = (script: string, transcript: string): boolean => {
    const a = normalizeWord(script);
    const b = normalizeWord(transcript);
    if (!a || !b) return false;
    if (a === b) return true;
    const shortest = Math.min(a.length, b.length);
    if (shortest < 3) return false;
    // Arabic writes the short vowels out of the word, so a misheard word is often two letters out
    // on a long word and one on a short one. Beyond that it is a different word.
    const allowed = shortest >= 6 ? 2 : 1;
    if (Math.abs(a.length - b.length) > allowed) return false;
    return levenshtein(a, b) <= allowed;
};

/**
 * Line the script up against the transcript.
 *
 * `totalDurationSec` only matters at the edges: script words before the transcript's first word or
 * after its last are spread between the edge of the audio and the nearest matched word.
 */
export const alignScriptToTranscript = (
    scriptWords: ReadonlyArray<string>,
    transcript: ReadonlyArray<TranscriptWord>,
    totalDurationSec?: number
): ScriptAlignment => {
    const script = scriptWords.map((word) => String(word ?? ''));
    const heard = transcript
        .filter((word) => Number.isFinite(word.startSec) && Number.isFinite(word.endSec))
        .slice()
        .sort((a, b) => a.startSec - b.startSec);
    if (!script.length) return { words: [], coverage: 0, gaps: [], matched: 0, total: 0 };
    if (!heard.length) {
        return {
            words: script.map((text) => ({ text, startSec: 0, endSec: 0, source: 'interpolated' as const })),
            coverage: 0,
            gaps: [{ fromWord: 0, words: script.length, fromSec: 0, toSec: totalDurationSec ?? 0 }],
            matched: 0,
            total: script.length,
        };
    }

    // Edit-distance alignment: matching is free, mishearing costs one, and a word nobody said costs
    // one too, so the cheapest path is the one that keeps the script and the transcript in order.
    const rows = script.length;
    const cols = heard.length;
    const cost: number[][] = Array.from({ length: rows + 1 }, () => new Array<number>(cols + 1).fill(0));
    for (let i = 0; i <= rows; i += 1) cost[i][0] = i;
    for (let j = 0; j <= cols; j += 1) cost[0][j] = j;
    for (let i = 1; i <= rows; i += 1) {
        for (let j = 1; j <= cols; j += 1) {
            const substitution = wordsMatch(script[i - 1], heard[j - 1].text) ? 0 : 1;
            cost[i][j] = Math.min(cost[i - 1][j] + 1, cost[i][j - 1] + 1, cost[i - 1][j - 1] + substitution);
        }
    }

    const pairs: { script: number; heard: number }[] = [];
    let i = rows;
    let j = cols;
    while (i > 0 && j > 0) {
        const substitution = wordsMatch(script[i - 1], heard[j - 1].text) ? 0 : 1;
        // A free diagonal is always taken: it is a word the transcriber placed, and a tie with a
        // deletion is not a reason to throw a measured time away.
        if (substitution === 0 && cost[i][j] === cost[i - 1][j - 1]) {
            pairs.push({ script: i - 1, heard: j - 1 });
            i -= 1;
            j -= 1;
        } else if (cost[i][j] === cost[i - 1][j] + 1) {
            i -= 1;
        } else {
            j -= 1;
        }
    }
    pairs.reverse();

    const times: (ScriptWordTime | null)[] = new Array(rows).fill(null);
    for (const pair of pairs) {
        times[pair.script] = {
            text: script[pair.script],
            startSec: heard[pair.heard].startSec,
            endSec: heard[pair.heard].endSec,
            source: 'transcript',
        };
    }

    // A gap bounded on both sides can be filled with measured times instead of a guess. When the
    // transcript placed exactly as many words inside the span as the gap has script words, those
    // words are the ones the transcriber heard where the script expected its own: the alignment only
    // dropped them because the text did not match, and their times are real. Adopting them replaces
    // an interpolated guess with a measurement, and the words that move are exactly the mishearings.
    //
    // The guard is count equality plus adjacency, so it can only reuse a time the transcriber
    // produced and can never invent one. A span wider than three words is left alone: the
    // measurement that justified adoption covered gaps of one to three words, and a long span whose
    // count happens to agree is where a coincidence would do the most damage.
    const placedIndexes = times.map((time, index) => (time ? index : -1)).filter((index) => index >= 0);
    const usedHeard = new Set(pairs.map((pair) => pair.heard));
    for (let k = 0; k + 1 < placedIndexes.length; k += 1) {
        const from = placedIndexes[k];
        const to = placedIndexes[k + 1];
        const size = to - from - 1;
        if (size < 1 || size > 3) continue;
        const inside: number[] = [];
        for (let h = 0; h < heard.length; h += 1) {
            if (usedHeard.has(h)) continue;
            const insideSpan =
                heard[h].startSec >= (times[from] as ScriptWordTime).endSec - 0.05 &&
                heard[h].endSec <= (times[to] as ScriptWordTime).startSec + 0.05;
            if (insideSpan) inside.push(h);
        }
        if (inside.length !== size) continue;
        inside.forEach((h, offset) => {
            const index = from + 1 + offset;
            times[index] = {
                text: script[index],
                startSec: heard[h].startSec,
                endSec: heard[h].endSec,
                source: 'transcript',
            };
            usedHeard.add(h);
        });
    }

    // A gap between two placed words is spread across the words that fell in it, weighted by their
    // length so a long word takes longer than a short one. The span is the audio's, not a guess.
    const gaps: AlignmentGap[] = [];
    const fill = (from: number, to: number, fromSec: number, toSec: number): void => {
        const span = script.slice(from, to);
        if (!span.length) return;
        const weights = span.map((word) => Math.max(1, normalizeWord(word).length || word.length));
        const totalWeight = weights.reduce((sum, value) => sum + value, 0) || 1;
        const length = Math.max(0, toSec - fromSec);
        let cursor = fromSec;
        span.forEach((text, offset) => {
            const start = cursor;
            cursor += (weights[offset] / totalWeight) * length;
            times[from + offset] = {
                text,
                startSec: Number(start.toFixed(3)),
                endSec: Number(Math.max(start, cursor).toFixed(3)),
                source: 'interpolated',
            };
        });
        gaps.push({ fromWord: from, words: span.length, fromSec: Number(fromSec.toFixed(3)), toSec: Number(toSec.toFixed(3)) });
    };

    let cursor = 0;
    let lastEnd = 0;
    for (let index = 0; index < rows; index += 1) {
        const placed = times[index];
        if (!placed) continue;
        fill(cursor, index, lastEnd, placed.startSec);
        cursor = index + 1;
        lastEnd = placed.endSec;
    }
    if (cursor < rows) fill(cursor, rows, lastEnd, Math.max(lastEnd, totalDurationSec ?? lastEnd));

    const words = times.map((word, index) => word ?? { text: script[index], startSec: 0, endSec: 0, source: 'interpolated' as const });
    const matched = words.filter((word) => word.source === 'transcript').length;
    return { words, coverage: matched / rows, gaps, matched, total: rows };
};
