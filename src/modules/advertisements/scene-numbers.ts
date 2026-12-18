/**
 * The numbers a line of narration actually says.
 *
 * The planner draws a quantity board for a number the sentence states, and the engine refuses a board
 * whose number its own scene never says. That refusal is only as good as this parse: on 18 Dec it
 * dropped legitimate figures, because "٢.٣ مليون" and "اتنين ونص" did not read as numbers and a scene
 * that did state its number lost its board in silence. So the parse covers what the narration really
 * contains - Arabic-Indic and Persian digits, the Arabic decimal separator, the multiplier words, and
 * the spoken forms - and it reports when it could not decide, because a parse that cannot decide must
 * never be the reason a figure disappears.
 */

const DIGIT_MAP: Record<string, string> = {
    '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
    '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
    '٫': '.', ',': '',
};

/** The spoken numbers a narration uses for small counts, and the fractions it uses beside them. */
const WORDS: Record<string, number> = {
    'صفر': 0, 'واحد': 1, 'واحدة': 1, 'اتنين': 2, 'اثنين': 2, 'اتنتين': 2, 'تلاتة': 3, 'ثلاثة': 3,
    'اربعة': 4, 'أربعة': 4, 'خمسة': 5, 'ستة': 6, 'سبعة': 7, 'تمانية': 8, 'ثمانية': 8, 'تسعة': 9, 'عشرة': 10,
    'عشرين': 20, 'ثلاثين': 30, 'اربعين': 40, 'أربعين': 40, 'خمسين': 50, 'ستين': 60, 'سبعين': 70,
    'تمانين': 80, 'ثمانين': 80, 'تسعين': 90, 'مية': 100, 'مائة': 100, 'مئة': 100,
    'ميتين': 200, 'مئتين': 200, 'مائتين': 200, 'تلتمية': 300, 'ثلاثمائة': 300, 'ثلاثمية': 300,
    // The hundreds are said as one word in Arabic, and the sky ad's narration says "سبعمائة" for its
    // 700: without these the parse found no number at all, so the board's cue stayed on the planner's
    // guess and every rule downstream fought it.
    'اربعةمية': 400, 'أربعمائة': 400, 'اربعمائة': 400, 'أربعمية': 400, 'اربعمية': 400, 'ربعمية': 400,
    'خمسمائة': 500, 'خمسمية': 500, 'خمسميه': 500,
    'ستمائة': 600, 'ستمية': 600,
    'سبعمائة': 700, 'سبعمية': 700, 'سبعميه': 700,
    'ثمانمائة': 800, 'تمانمائة': 800, 'تمنمية': 800, 'ثمانمية': 800,
    'تسعمائة': 900, 'تسعمية': 900,
};

/** The hundred a small count multiplies: "سبعة مائة" is the same 700 said in two words. */
const HUNDRED_WORDS = new Set(['مية', 'مائة', 'مئة']);

const MULTIPLIERS: Record<string, number> = {
    'ألف': 1e3, 'الف': 1e3, 'آلاف': 1e3, 'الاف': 1e3, 'ألاف': 1e3,
    'مليون': 1e6, 'مليونين': 2e6, 'ملايين': 1e6,
    'مليار': 1e9, 'مليارين': 2e9, 'مليارات': 1e9,
};

const FRACTIONS: Record<string, number> = { 'نص': 0.5, 'ونص': 0.5, 'ربع': 0.25, 'وتلت': 1 / 3, 'تلت': 1 / 3 };

const normalize = (text: string): string =>
    text.replace(/[٠-٩۰-۹٫,]/g, (character) => DIGIT_MAP[character] ?? character);

export interface SpokenNumbers {
    /** Every number the line says with confidence. */
    values: number[];
    /** True when the line holds something number-shaped this parse could not turn into a number. */
    unsure: boolean;
}

/**
 * Read the numbers out of one line.
 *
 * Digits are read as written, a digit group followed by a multiplier word is multiplied, and a small
 * spoken count followed by a fraction adds it ("اتنين ونص" is 2.5). A word that looks like a number
 * but is not in the tables above sets `unsure`, which is the signal not to act on the parse.
 */
export const spokenNumbers = (text: string): SpokenNumbers => {
    const tokens = normalize(text).split(/\s+/).filter(Boolean);
    const values: number[] = [];
    let unsure = false;
    for (let index = 0; index < tokens.length; index += 1) {
        const token = tokens[index].replace(/[^\d.\u0621-\u064Aa-zA-Z]/g, '');
        if (!token) continue;
        const numeric = /^\d+(\.\d+)?$/.test(token) ? Number(token) : null;
        if (numeric !== null) {
            const next = tokens[index + 1]?.replace(/[^\u0621-\u064A]/g, '') ?? '';
            const multiplier = MULTIPLIERS[next];
            if (multiplier) {
                values.push(numeric * multiplier);
                index += 1;
                continue;
            }
            const fraction = FRACTIONS[next];
            if (fraction && fraction < 1) {
                values.push(numeric + fraction);
                index += 1;
                continue;
            }
            values.push(numeric);
            continue;
        }
        const word = WORDS[token];
        if (word !== undefined) {
            const next = tokens[index + 1]?.replace(/[^\u0621-\u064A]/g, '') ?? '';
            const fraction = FRACTIONS[next];
            if (fraction && fraction < 1) {
                values.push(word + fraction);
                index += 1;
                continue;
            }
            const multiplier = MULTIPLIERS[next];
            if (multiplier) {
                values.push(word * multiplier);
                index += 1;
                continue;
            }
            values.push(word);
            continue;
        }
        if (MULTIPLIERS[token] !== undefined || FRACTIONS[token] !== undefined) {
            // A multiplier with nothing to multiply, or a fraction on its own: the line says something
            // numeric and this parse cannot say what.
            unsure = true;
        }
    }
    return { values, unsure };
};

export type QuantityBoardDecision = 'keep' | 'drop' | 'keep-unsure';

/**
 * Whether a quantity board belongs to the scene it was drawn in.
 *
 * Drop only on a proven conflict: the scene says numbers, and the board's value is not one of them.
 * Everything else keeps the board - including a line this parse could not read - because a figure
 * that disappears without a word is worse than a figure that might not belong.
 */
export const quantityBoardDecision = (text: string, value: number): QuantityBoardDecision => {
    const spoken = spokenNumbers(text);
    if (spoken.unsure) return 'keep-unsure';
    if (spoken.values.length === 0) return 'keep';
    const wanted = Math.abs(value);
    const found = spoken.values.some((spokenValue) => Math.abs(spokenValue - wanted) < 1e-6);
    if (found) return 'keep';
    // A number written in the same sentence with a multiplier reads as one value; anything else that
    // shares the digits is the same number said a different way.
    const sharesDigits = spoken.values.some((spokenValue) => String(spokenValue).startsWith(String(wanted)) || String(wanted).startsWith(String(spokenValue)));
    return sharesDigits ? 'keep' : 'drop';
};

/**
 * The unit a sentence counts in, when it names one.
 *
 * A board's number can match its sentence and still be wrong: on 19 Dec a card read "2.5 بلوكة" in a
 * sentence counting tons. The number rule compared values only, so it kept the card - the sentence
 * says 2.5 and the card says 2.5 - while the card measured blocks in a sentence about tonnage. The
 * unit is half of what a figure states, so the rule has to read it.
 *
 * A family is what makes "كيلومتر" and "كم" the same word: the card may abbreviate what the voice
 * says. Words are compared with their own noise stripped (the article, the case endings, the Arabic
 * letters that alternate in speech), which is the same treatment the number parse gives its digits.
 */
const UNIT_FAMILIES: Record<string, string[]> = {
    mass: ['طن', 'اطنان', 'كيلو', 'كيلوجرام', 'كجم', 'كج', 'جرام', 'جم', 'ton', 'tons', 'kg', 'kilogram', 'kilogramme', 'gram', 'g'],
    length: ['متر', 'امتار', 'كيلومتر', 'كم', 'سنتيمتر', 'سم', 'مليمتر', 'ملم', 'mile', 'meter', 'metre', 'kilometer', 'kilometre', 'centimeter', 'millimeter', 'mm', 'cm', 'km'],
    time: ['ثانية', 'ثواني', 'دقيقة', 'دقائق', 'ساعة', 'ساعات', 'يوم', 'ايام', 'اسبوع', 'اسابيع', 'شهر', 'شهور', 'سنة', 'سنوات', 'عام', 'اعوام', 'second', 'minute', 'hour', 'day', 'week', 'month', 'year'],
    power: ['واط', 'كيلوواط', 'ميجاواط', 'جيجاواط', 'واطس', 'watt', 'kilowatt', 'megawatt', 'gigawatt', 'kw', 'mw', 'gw'],
    wavelength: ['نانومتر', 'ميكرومتر', 'nanometer', 'nanometre', 'micrometer', 'nm'],
    area: ['مترمربع', 'كيلومترمربع', 'هكتار', 'فدان', 'squaremeter', 'hectare', 'acre'],
    volume: ['لتر', 'مليلتر', 'جالون', 'مترمكعب', 'litre', 'liter', 'milliliter', 'gallon', 'cubicmeter'],
};

/** A word with the noise the voice does not say taken off: the article, the endings, the variants. */
const normalizeUnitWord = (value: string): string =>
    String(value ?? '')
        .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
        .replace(/[أإآٱ]/g, 'ا')
        .replace(/[ىي]/g, 'ي')
        .replace(/ة/g, 'ه')
        .replace(/^ال/, '')
        .replace(/[^\p{L}\p{N}]/gu, '')
        .toLowerCase();

/** The family a word belongs to, or null when it names no unit this rule knows. */
const unitFamilyOf = (value: string): string | null => {
    const word = normalizeUnitWord(value);
    if (!word) return null;
    for (const [family, words] of Object.entries(UNIT_FAMILIES)) {
        if (words.some((candidate) => normalizeUnitWord(candidate) === word)) return family;
    }
    return null;
};

/**
 * Whether the sentence says the unit its card prints.
 *
 * Three answers, and the same discipline as the number rule: `spoken` when the unit or a word of its
 * own family is in the sentence, `absent` when the sentence names units and none of them is this one,
 * `silent` when the sentence names no unit at all. Only `absent` drops the card, because a sentence
 * that counts nothing in particular cannot contradict the unit printed on it.
 */
export const unitSpokenInSentence = (text: string, unit: string): 'spoken' | 'absent' | 'silent' => {
    const wanted = normalizeUnitWord(unit);
    if (!wanted) return 'spoken';
    const tokens = String(text ?? '')
        .split(/[^\p{L}\p{N}]+/u)
        .map((token) => normalizeUnitWord(token))
        .filter(Boolean);
    const families = new Set(tokens.map((token) => unitFamilyOf(token)).filter((family): family is string => Boolean(family)));
    if (!families.size) {
        // A sentence that counts nothing in particular cannot contradict a card: the unit is spoken
        // when the words are there, and silent when they are not.
        return tokens.includes(wanted) ? 'spoken' : 'silent';
    }
    const own = unitFamilyOf(unit);
    // The sentence counts in a unit, and this card does not count in that unit. Whether the word is
    // printed in the sentence or not, the figure is about something else: "2.5 بلوكة" inside a
    // sentence about tonnage is a number that answers a different question.
    if (!own) return 'absent';
    return families.has(own) ? 'spoken' : 'absent';
};

/** The shape the enforcement needs: a scene with words and components, and nothing else. */
interface NumberedScene {
    id?: string;
    words?: unknown[];
    components?: unknown[];
}

interface NumberedProject {
    scenes?: NumberedScene[];
}

/**
 * The number rule, asked once, where a plan is finalised.
 *
 * The planner repairs a plan while it is being made, but a plan is mutated after that: the cuts are
 * retimed onto the narration's pauses, cues are clamped, scenes are merged. Each of those can move a
 * board out of the scene that says its number, and each was found by a film failing. So the rule is
 * enforced here, on the plan that leaves preparation, and anything that changes scenes later has to
 * come through this point rather than remember the rule for itself.
 *
 * Returns the project it was given, with the offending boards removed, and the ids of the scenes it
 * touched so the drop is visible in the log rather than silent.
 */
export const enforceSceneNumbers = <T extends NumberedProject>(project: T): { project: T; dropped: string[] } => {
    const dropped: string[] = [];
    const scenes = Array.isArray(project.scenes) ? project.scenes : [];
    for (const scene of scenes) {
        const components = Array.isArray(scene.components) ? scene.components : [];
        const text = (Array.isArray(scene.words) ? scene.words : [])
            .map((word) => String((Array.isArray(word) ? word[0] : word) ?? ''))
            .join(' ');
        scene.components = components.filter((component) => {
            if (!component || typeof component !== 'object') return true;
            const entry = component as { kind?: string; props?: { relation?: unknown; value?: unknown } };
            if (entry.kind !== 'board') return true;
            const relation = String(entry.props?.relation ?? '');
            if (relation !== 'quantity' && relation !== 'n') return true;
            const value = entry.props?.value;
            if (typeof value !== 'number') return true;
            if (quantityBoardDecision(text, value) === 'drop') {
                dropped.push(`${scene.id ?? '?'}:${value}`);
                return false;
            }
            // The unit is the other half of what the card states. A card in a sentence counting tons
            // that prints blocks is a figure about something else, however well its number matches.
            const unit = (entry.props as { unit?: unknown }).unit;
            if (typeof unit === 'string' && unitSpokenInSentence(text, unit) === 'absent') {
                dropped.push(`${scene.id ?? '?'}:${value} ${unit}`);
                return false;
            }
            return true;
        });
    }
    return { project, dropped };
};
