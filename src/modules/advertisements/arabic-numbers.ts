/**
 * The numbers a sentence actually says.
 *
 * A drawing that prints a figure the voice never says is the platform being wrong out loud: on 28 Dec
 * a bar read 300 while its sentence said three hundred and forty, and a board printed 1969 under a
 * sentence about a circle with a cross. The composer reads a sentence and writes a number into the
 * drawing, and the reading is a model's opinion; this module is the check against the words.
 *
 * Arabic narration spells its numbers out, so digits alone are not enough: "ثلاثمائة وأربعين" is 340 and
 * carries no digit anywhere. Both forms are read here - Western and Arabic-Indic digits, and the number
 * words up to the millions - and the plan keeps only what the words support.
 */

const ARABIC_INDIC = /[\u0660-\u0669\u06F0-\u06F9]/g;

/** ٠-٩ and ۰-۹ to 0-9, so one numeral reader covers every form a caption may use. */
export const normaliseDigits = (text: string): string =>
    text.replace(ARABIC_INDIC, (d) => {
        const code = d.charCodeAt(0);
        const base = code >= 0x06f0 ? 0x06f0 : 0x0660;
        return String(code - base);
    });

const UNITS: Record<string, number> = {
    صفر: 0,
    واحد: 1, واحدة: 1,
    اثنان: 2, اثنين: 2, اثنتان: 2, اثنتين: 2, // "اثنين" is also the accusative of "two"
    ثلاث: 3, ثلاثة: 3, ثلاثه: 3,
    أربع: 4, أربعة: 4, اربع: 4, اربعة: 4,
    خمس: 5, خمسة: 5, خمسه: 5,
    ست: 6, ستة: 6, سته: 6,
    سبع: 7, سبعة: 7, سبعه: 7,
    ثمان: 8, ثمانية: 8, ثمانيه: 8, تمانية: 8, تمانيه: 8, تمن: 8,
    تسع: 9, تسعة: 9, تسعه: 9,
};

const TENS: Record<string, number> = {
    عشر: 10, عشرة: 10, عشره: 10,
    عشرون: 20, عشرين: 20,
    ثلاثون: 30, ثلاثين: 30,
    أربعون: 40, أربعين: 40, اربعون: 40, اربعين: 40,
    خمسون: 50, خمسين: 50,
    ستون: 60, ستين: 60,
    سبعون: 70, سبعين: 70,
    ثمانون: 80, ثمانين: 80, تمانين: 80,
    تسعون: 90, تسعين: 90,
};

const HUNDREDS: Record<string, number> = {
    مائة: 100, مئة: 100, مائه: 100, مائةٍ: 100,
    مائتان: 200, مائتين: 200,
    ثلاثمائة: 300, ثلاثمئة: 300, ثلاثمائه: 300,
    أربعمائة: 400, أربعمئة: 400, اربعمائة: 400, اربعمئة: 400,
    خمسمائة: 500, خمسمئة: 500,
    ستمائة: 600, ستمئة: 600,
    سبعمائة: 700, سبعمئة: 700,
    ثمانمائة: 800, ثمانمئة: 800,
    تسعمائة: 900, تسعمئة: 900,
};

/** A scale word multiplies everything counted before it: "ثلاثمائة ألف" is 300,000. */
const SCALES: Record<string, number> = {
    ألف: 1_000, الف: 1_000, ألفان: 2_000, الفان: 2_000, ألفين: 2_000, الفين: 2_000,
    آلاف: 1_000, الاف: 1_000,
    مليون: 1_000_000, مليونان: 2_000_000, مليونين: 2_000_000, ملايين: 1_000_000,
    مليار: 1_000_000_000, مليارين: 2_000_000_000, مليارات: 1_000_000_000,
};

const FRACTIONS: Record<string, number> = {
    نصف: 0.5,
    ثلث: 1 / 3,
    ربع: 0.25,
};

const NUMBER_WORDS = new Set([
    ...Object.keys(UNITS),
    ...Object.keys(TENS),
    ...Object.keys(HUNDREDS),
    ...Object.keys(SCALES),
    ...Object.keys(FRACTIONS),
]);

/**
 * "و" is the conjunction between the parts of one number: "ثلاثمائة وأربعين".
 *
 * It is only stripped when what is left is itself a number word. "واحد" and "واحدة" begin with the same
 * letter and are numbers in their own right, and stripping them read "واحد وخمسين سنة" as 50 rather than
 * 51 on the zodiac film's own script.
 */
const stripConjunction = (word: string): string => {
    if (NUMBER_WORDS.has(word)) return word;
    if (word.length > 2 && word.startsWith('و')) {
        const bare = word.slice(1);
        if (NUMBER_WORDS.has(bare)) return bare;
    }
    return word;
};

const tokenise = (text: string): string[] =>
    normaliseDigits(text)
        .replace(/[^\p{L}\p{N}.,:%\s-]/gu, ' ')
        .split(/\s+/)
        .map((word) => word.trim())
        .filter(Boolean);

/**
 * Every number the text states, in the order it states them.
 *
 * Digits are read as they are written ("3.5", "1,000", "35.5:1" is two numbers, 35.5 and 1). Number
 * words are accumulated per group and closed by a scale word or by anything that is not a number word,
 * so "سنة ألف وتسعمائة وتسعة وستين" reads as 1969 rather than four separate numbers.
 */
export const numbersInText = (text: string): number[] => {
    const found: number[] = [];
    for (const token of tokenise(text)) {
        const digits = token.replace(/,/g, '');
        if (/^\d+(\.\d+)?$/.test(digits)) {
            found.push(Number(digits));
            continue;
        }
        // A ratio or a range carries two numbers: "35.5:1", "1968-1969", "10%".
        const parts = digits.split(/[:/%-]/).filter(Boolean);
        if (parts.length > 1 && parts.every((part) => /^\d+(\.\d+)?$/.test(part))) {
            for (const part of parts) found.push(Number(part));
        }
    }

    let group = 0;
    let total = 0;
    let open = false;
    const close = (): void => {
        if (!open) return;
        total += group;
        found.push(total);
        group = 0;
        total = 0;
        open = false;
    };
    for (const raw of tokenise(text)) {
        if (/^\d/.test(raw)) {
            close();
            continue;
        }
        const word = stripConjunction(raw);
        const unit = UNITS[word];
        const ten = TENS[word];
        const hundred = HUNDREDS[word];
        const scale = SCALES[word];
        const fraction = FRACTIONS[word];
        if (unit !== undefined) {
            group += unit;
            open = true;
            continue;
        }
        if (ten !== undefined) {
            group += ten;
            open = true;
            continue;
        }
        if (hundred !== undefined) {
            group += hundred;
            open = true;
            continue;
        }
        if (fraction !== undefined) {
            close();
            found.push(fraction);
            continue;
        }
        if (scale !== undefined) {
            const counted = group || 1;
            total += counted * scale;
            group = 0;
            open = true;
            continue;
        }
        close();
    }
    close();
    return found.filter((value) => Number.isFinite(value));
};

/**
 * Does the text say this number?
 *
 * A figure printed to one decimal place is the same number as the integer the words state ("35.5" and
 * "35" are not, so the comparison is exact to a small tolerance rather than rounded).
 */
export const saysNumber = (text: string, value: number): boolean => {
    if (!Number.isFinite(value)) return false;
    const said = numbersInText(text);
    return said.some((number) => Math.abs(number - value) < 1e-6);
};
