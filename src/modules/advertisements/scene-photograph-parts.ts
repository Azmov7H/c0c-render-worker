/**
 * The part a scene's own sentence asks for.
 *
 * The reserve drawing is chosen from what the scene is about rather than from a list of favourite
 * icons: the engine drops a figure from a scene whose parts are invented and unlabelled, and a part
 * with no relation to the sentence is decoration. The default is a chart, which is unambiguously an
 * image and is not one of the invented icons.
 */
const PHOTOGRAPH_PART_WORDS: Array<[RegExp, string]> = [
    [/أهرام|هرم/u, 'pyramid'],
    [/أشخاص|شخص|ناس|ناجين|ناج|ضحية|ضحايا|قاتل|رجل|امرأة/u, 'person'],
    [/مدينة|شارع|شوارع|مناطق|منطقة|سان فرانسيسكو|كاليفورنيا|حي/u, 'city'],
    [/رسائل|رسالة|ملفات|ملف|سجلات|سجل|أرشيف|وثائق|شيفرة|شيفرات|رموز|كتاب|ورق/u, 'book'],
    [/خريطة|خرائط|موقع|مواقع|مكان|أماكن/u, 'pin'],
    [/أرقام|رقم|نسبة|إحصاء|معدل|معدلات/u, 'chart'],
    [/زيادة|ارتفاع|انخفاض|اتجاه|تزايد/u, 'arrow'],
    [/صوت|أصوات|ضوء|موجة|موجات|تردد/u, 'wave'],
    [/كوكب|فضاء|الأرض/u, 'planet'],
    [/نجوم|نجمة/u, 'stars'],
    [/ذرة|جزيء/u, 'atom'],
    [/مفاعل|نووي/u, 'reactor'],
    [/فطر/u, 'mushroom'],
    [/علم|دولة|راية/u, 'flag'],
];

export const photographPartFor = (narration: string, words: string[]): string => {
    const said = [narration, ...words].join(' ');
    for (const [pattern, part] of PHOTOGRAPH_PART_WORDS) {
        if (pattern.test(said)) return part;
    }
    return 'chart';
};

