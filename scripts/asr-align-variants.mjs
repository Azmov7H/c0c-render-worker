/**
 * The alignment, with the two levers worth testing made switchable.
 *
 * Nothing here is the shipped aligner: src/modules/audio/script-align.ts stays as it is until a
 * variant wins on measured numbers. This is the measurement copy, and it can be re-run over any
 * stored transcript, so comparing matching rules costs nothing after the decode has been paid for.
 *
 * Levers:
 *   tolerance 'strict' - the shipped rule: one edit on words of 3+, two on words of 6+.
 *   tolerance 'loose4' - two edits allowed down to 4 letters, so a short misheard word can match.
 *   adopt              - a short interior gap takes the transcript words that fell inside it when
 *                        there are exactly as many as the gap has script words, instead of a
 *                        length weighted guess across the span.
 */
import { readFileSync } from 'node:fs';
import { normalizeWord, wordsMatch } from '../dist/modules/audio/script-align.js';

/** Sentence boundaries, from the script's own punctuation. */
export const sentencesOf = (scriptWords) => {
    const ends = [];
    scriptWords.forEach((word, index) => { if (/[.!?؟]$/.test(word)) ends.push(index); });
    const out = [];
    let start = 0;
    for (const end of ends) { out.push({ from: start, to: end }); start = end + 1; }
    if (start < scriptWords.length) out.push({ from: start, to: scriptWords.length - 1 });
    return out;
};

const levenshteinWithin = (a, b, limit) => {
    if (Math.abs(a.length - b.length) > limit) return limit + 1;
    let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
    for (let i = 1; i <= a.length; i += 1) {
        const current = [i];
        let best = current[0];
        for (let j = 1; j <= b.length; j += 1) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
            if (current[j] < best) best = current[j];
        }
        if (best > limit) return limit + 1;
        previous = current;
    }
    return previous[b.length];
};

const makeMatch = (tolerance) => (script, transcript) => {
    if (tolerance === 'strict') return wordsMatch(script, transcript);
    const a = normalizeWord(script);
    const b = normalizeWord(transcript);
    if (!a || !b) return false;
    if (a === b) return true;
    const shortest = Math.min(a.length, b.length);
    const minimum = tolerance === 'loose4' ? 4 : 3;
    if (shortest < minimum) return false;
    const allowed = shortest >= 6 ? 2 : 1;
    return levenshteinWithin(a, b, allowed) <= allowed;
};

export const alignVariant = (scriptWords, heard, totalSec, { tolerance = 'strict', adopt = false } = {}) => {
    const match = makeMatch(tolerance);
    const rows = scriptWords.length;
    const cols = heard.length;
    const cost = Array.from({ length: rows + 1 }, () => new Array(cols + 1).fill(0));
    for (let i = 0; i <= rows; i += 1) cost[i][0] = i;
    for (let j = 0; j <= cols; j += 1) cost[0][j] = j;
    for (let i = 1; i <= rows; i += 1) {
        for (let j = 1; j <= cols; j += 1) {
            const substitution = match(scriptWords[i - 1], heard[j - 1].text) ? 0 : 1;
            cost[i][j] = Math.min(cost[i - 1][j] + 1, cost[i][j - 1] + 1, cost[i - 1][j - 1] + substitution);
        }
    }
    const pairs = [];
    let i = rows, j = cols;
    while (i > 0 && j > 0) {
        const substitution = match(scriptWords[i - 1], heard[j - 1].text) ? 0 : 1;
        if (substitution === 0 && cost[i][j] === cost[i - 1][j - 1]) { pairs.push({ script: i - 1, heard: j - 1 }); i -= 1; j -= 1; }
        else if (cost[i][j] === cost[i - 1][j] + 1) i -= 1;
        else j -= 1;
    }
    pairs.reverse();

    const times = new Array(rows).fill(null);
    const used = new Set();
    for (const pair of pairs) {
        used.add(pair.heard);
        times[pair.script] = { text: scriptWords[pair.script], startSec: heard[pair.heard].startSec, endSec: heard[pair.heard].endSec, source: 'transcript' };
    }

    let adopted = 0;
    const adoptLog = [];
    if (adopt) {
        const placedIdx = times.map((t, index) => (t ? index : -1)).filter((index) => index >= 0);
        for (let k = 0; k + 1 < placedIdx.length; k += 1) {
            const from = placedIdx[k], to = placedIdx[k + 1];
            const size = to - from - 1;
            if (size < 1 || size > 3) continue;
            const inside = [];
            for (let h = 0; h < heard.length; h += 1) {
                if (used.has(h)) continue;
                if (heard[h].startSec >= times[from].endSec - 0.05 && heard[h].endSec <= times[to].startSec + 0.05) inside.push(h);
            }
            if (inside.length !== size) continue;
            inside.forEach((h, offset) => {
                const index = from + 1 + offset;
                times[index] = { text: scriptWords[index], startSec: heard[h].startSec, endSec: heard[h].endSec, source: 'transcript' };
                used.add(h);
                adopted += 1;
                adoptLog.push({ word: scriptWords[index], heard: heard[h].text, atSec: heard[h].startSec });
            });
        }
    }

    const gaps = [];
    const fill = (from, to, fromSec, toSec) => {
        const span = scriptWords.slice(from, to);
        if (!span.length) return;
        const weights = span.map((word) => Math.max(1, normalizeWord(word).length || word.length));
        const totalWeight = weights.reduce((sum, value) => sum + value, 0) || 1;
        const length = Math.max(0, toSec - fromSec);
        let cursor = fromSec;
        span.forEach((text, offset) => {
            const start = cursor;
            cursor += (weights[offset] / totalWeight) * length;
            times[from + offset] = { text, startSec: Number(start.toFixed(3)), endSec: Number(Math.max(start, cursor).toFixed(3)), source: 'interpolated' };
        });
        gaps.push({ fromWord: from, words: span.length, fromSec: Number(fromSec.toFixed(3)), toSec: Number(toSec.toFixed(3)) });
    };

    let cursor = 0, lastEnd = 0;
    for (let index = 0; index < rows; index += 1) {
        if (!times[index]) continue;
        fill(cursor, index, lastEnd, times[index].startSec);
        cursor = index + 1;
        lastEnd = times[index].endSec;
    }
    if (cursor < rows) fill(cursor, rows, lastEnd, Math.max(lastEnd, totalSec));

    const matched = times.filter((t) => t && t.source === 'transcript').length;
    const worst = gaps.slice().sort((a, b) => (b.toSec - b.fromSec) - (a.toSec - a.fromSec))[0];
    return {
        tolerance,
        adopt: Boolean(adopt),
        coverage: matched / rows,
        matched,
        adopted,
        adoptLog,
        interpolated: rows - matched,
        gaps: gaps.length,
        maxGapSec: worst ? Number((worst.toSec - worst.fromSec).toFixed(2)) : 0,
        gapsOverHalfSecond: gaps.filter((g) => g.toSec - g.fromSec > 0.5).length,
        wordsInGapsOverHalfSecond: gaps.filter((g) => g.toSec - g.fromSec > 0.5).reduce((s, g) => s + g.words, 0),
        gapList: gaps,
        words: times,
    };
};

// CLI: re-run the variants over a stored arm, so a matching rule can be tested without a decode.
if (process.argv[1] && process.argv[1].endsWith('asr-align-variants.mjs')) {
    const file = process.argv[2];
    const arm = JSON.parse(readFileSync(file, 'utf8'));
    const scriptWords = JSON.parse(readFileSync('fixtures/asr/script.json', 'utf8')).words;
    const pass = arm.passes[0];
    const heard = pass.transcript.map((w) => ({ text: w.t, startSec: w.s, endSec: w.e }));
    for (const options of [
        { tolerance: 'strict', adopt: false },
        { tolerance: 'strict', adopt: true },
        { tolerance: 'loose4', adopt: false },
        { tolerance: 'loose4', adopt: true },
    ]) {
        const v = alignVariant(scriptWords, heard, arm.durationSec, options);
        console.log(`${arm.arm}\t${v.tolerance}\tadopt=${v.adopt}\tcoverage=${(v.coverage * 100).toFixed(2)}%\tadopted=${v.adopted}\tgaps=${v.gaps}\tmaxGap=${v.maxGapSec}s\tinGapsOverHalf=${v.wordsInGapsOverHalfSecond}`);
        if (v.adopt && v.adoptLog.length) {
            console.log('  adopted: ' + v.adoptLog.slice(0, 25).map((a) => `${a.word}~${a.heard}@${a.atSec}`).join(' | '));
        }
    }
}
