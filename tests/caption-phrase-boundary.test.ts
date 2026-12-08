import { describe, expect, it } from 'vitest';

import { captionLines, captionWordGroups } from '../src/modules/advertisements/motion-engine';

/** Words with no times at all: the budget is the only thing left to decide a line. */
const flat = (text: string) =>
    text
        .split(/\s+/)
        .filter(Boolean)
        .map((word) => ({ text: word, start: 0, end: 0 }));

describe('caption lines break at the pauses in the voice', () => {
    it('ends a line on a pause even though the budget had room for more', () => {
        // The real 92 s ad carries no punctuation in its word timings, so a gap is the only phrase
        // end there is. The speaker here pauses after ورق, and the budget had room for more words.
        const lines = captionLines([
            { text: 'لما', start: 16.2, end: 16.5 },
            { text: 'بنكتب', start: 16.6, end: 17.1 },
            { text: 'على', start: 17.2, end: 17.4 },
            { text: 'ورق', start: 17.5, end: 17.9 },
            { text: 'المخ', start: 18.2, end: 18.5 },
            { text: 'بيستقبل', start: 18.6, end: 19.1 },
        ]);
        expect(lines.map((line) => line.map((word) => word.text).join(' '))).toEqual([
            'لما بنكتب على ورق',
            'المخ بيستقبل',
        ]);
    });

    it('never ends a line on a connector, even when the budget says so', () => {
        // A budget-only break would land on `على`; the rule steps back off it.
        const lines = captionWordGroups('دي نقطة مهمة لصحة العين على المدى الطويل');
        for (const line of lines) {
            const last = line[line.length - 1];
            expect(['على', 'في', 'من', 'و', 'اللي', 'إلى']).not.toContain(last);
        }
    });

    it('breaks a long punctuation-free clause on its pause', () => {
        // Same shape as the real ad: no punctuation anywhere, one pause after the question.
        const text = 'بتساءل ازاي الورق لسه مهم في عصر الشاشات دي الموضوع مش مجرد حنين للماضي خالص';
        let clock = 0;
        const words = text.split(' ').map((word) => {
            const start = clock;
            const end = start + 0.4;
            clock = end + (word === 'دي' ? 0.9 : 0.02);
            return { text: word, start, end };
        });
        const lines = captionLines(words).map((line) => line.map((word) => word.text).join(' '));
        expect(lines[0]).toBe('بتساءل ازاي الورق لسه مهم في عصر الشاشات دي');
    });

    it('never drops or reorders a word', () => {
        const text = 'ثم ينتقل المشهد إلى نافذة حاسوب تعرض صفحة جريدة قديمة، وكأنها تبحث عن نقطة اتصال.';
        const words = text.split(/\s+/);
        expect(captionWordGroups(text).flat()).toEqual(words);
        expect(captionLines(flat(text)).flat().map((word) => word.text)).toEqual(words);
    });
});
