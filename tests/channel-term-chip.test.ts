import { describe, expect, it } from 'vitest';

import { renderScenesHtml } from '../src/modules/advertisements/scenes-engine';
import { SCENES_SCHEMA_VERSION, sceneComponentSchema } from '../src/modules/advertisements/scenes.schema';

/**
 * The term chip: one short label on the picture, and its own kind.
 *
 * A render cannot prove this today (the month's render pool is spent until 1 January), so the proof
 * is the document plus the engine's own decision function, run here exactly as it ships: the two
 * functions are lifted out of the rendered document and called, rather than re-implemented in the
 * test, so a change to the rule fails this file.
 *
 * The two ways this goes wrong silently are pinned first, because both look fine in code:
 *
 *   1. A chip must survive the captions being off. It is not a caption, and the reference frame
 *      carries the chip with no captions on the picture at all.
 *   2. A chip whose word the caption already says must not be drawn. That duplication was removed
 *      from the frame last night and must not come back through the chip.
 */
const plan = (components: unknown[], words: string[][], captions: boolean) =>
    ({
        version: SCENES_SCHEMA_VERSION,
        language: 'ar' as const,
        direction: 'rtl' as const,
        topic: 'المريخ',
        theme: {
            name: 'Avyra dark',
            background: '#07090b',
            surface: '#161618',
            surfaceRaised: '#27272a',
            accent: '#b38bf9',
            positive: '#34d399',
            warning: '#f59e0b',
            danger: '#f43e5c',
            text: '#ffffff',
            textMuted: '#a1a1aa',
            displayFont: 'Space Grotesk',
            monoFont: 'DejaVu Sans Mono',
        },
        scenes: [
            {
                id: 's1',
                section: 'القصة',
                start: 0,
                end: 4,
                narration: words.map((w) => w[0]).join(' '),
                words,
                components,
                backdrop: { query: 'mars surface', dim: 0.72 },
            },
        ],
        captions,
    }) as never;

const html = (components: unknown[], words: string[][], captions = true) =>
    renderScenesHtml(plan(components, words, captions), { width: 1080, height: 1920, fps: 30, captions, mark: null });

/** The engine's own decision function, lifted from the document it ships in. */
const chipDecision = (documentHtml: string, captionsOn: boolean) => {
    const source = documentHtml.match(/function normalizeTerm[\s\S]*?\n}\nfunction termChipText[\s\S]*?\n}/);
    expect(source, 'the chip rule must be in the rendered document').not.toBeNull();
    return new Function('window', `${source![0]}\nreturn termChipText;`)({ __CAPTIONS__: captionsOn }) as (scene: {
        components: unknown[];
        words: string[][];
    }) => string | null;
};

const kinetic = { kind: 'kinetic', props: { words: [{ text: 'كلمة', at: 0 }] } };
const term = (text: string) => ({ kind: 'term', props: { text } });
const words = (list: string[]) => list.map((w, i) => [w, i * 0.4, i * 0.4 + 0.4]);

describe('the term chip', () => {
    it('is its own component kind, so it is legal on a scene with no other component', () => {
        expect(sceneComponentSchema.safeParse(term('المريخ')).success).toBe(true);
        // A chip is a label: it has no room for a sentence.
        expect(sceneComponentSchema.safeParse(term('x'.repeat(25))).success).toBe(false);
    });

    it('is drawn on a scene whose captions are off', () => {
        const off = html([kinetic, term('المريخ')], words(['كان', 'في', 'حياة', 'على', 'المريخ']), false);
        const decide = chipDecision(off, false);

        // The narration says the word, and with the captions off nothing on the picture says it.
        expect(decide({ components: [kinetic, term('المريخ')], words: words(['كان', 'في', 'حياة', 'على', 'المريخ']) })).toBe(
            'المريخ'
        );
    });

    it('is not drawn when the caption on the picture already says its word', () => {
        const on = html([kinetic, term('المريخ')], words(['كان', 'في', 'حياة', 'على', 'المريخ']), true);
        const decide = chipDecision(on, true);

        expect(decide({ components: [kinetic, term('المريخ')], words: words(['كان', 'في', 'حياة', 'على', 'المريخ']) })).toBeNull();
        // The same scene with the word nowhere in the caption keeps its chip.
        expect(decide({ components: [kinetic, term('المريخ')], words: words(['كان', 'في', 'حياة', 'على', 'الكوكب']) })).toBe(
            'المريخ'
        );
        // Arabic spelling variants are the same word: the definite article and the hamza forms.
        expect(decide({ components: [kinetic, term('مريخ')], words: words(['على', 'المريخ', 'الاحمر']) })).toBeNull();
        expect(decide({ components: [kinetic, term('إنسان')], words: words(['كان', 'انسان', 'هناك']) })).toBeNull();
    });

    it('is a legal no-op on a scene with no term', () => {
        const document = html([kinetic], words(['كان', 'في', 'حياة']), true);
        const decide = chipDecision(document, true);

        expect(decide({ components: [kinetic], words: words(['كان', 'في', 'حياة']) })).toBeNull();
        expect(decide({ components: [kinetic, { kind: 'term', props: { text: '   ' } }], words: [] })).toBeNull();
        // An empty chip never reaches the frame as an empty pill.
        expect(document).toContain('.termchip{');
    });

    it('sits bottom centre on the picture as a dark pill in white bold, above the strip', () => {
        const document = html([kinetic, term('المريخ')], words(['كان', 'في', 'حياة']), false);

        expect(document).toMatch(/\.termchip\{[^}]*left:50%/);
        expect(document).toMatch(/\.termchip\{[^}]*translateX\(-50%\)/);
        expect(document).toMatch(/\.termchip\{[^}]*background:rgba\(8,10,14,\.82\)/);
        expect(document).toMatch(/\.termchip\{[^}]*color:#fff/);
        expect(document).toMatch(/\.termchip\{[^}]*font-weight:700/);
        expect(document).toMatch(/\.termchip\{[^}]*border-radius:999px/);
        // Its foot is measured from the picture's own bottom edge, so it never lands in the band.
        expect(document).toContain('chip.style.bottom = (SCENE_BOTTOM + Math.round(26 * SCALE))');
    });

    it('is drawn on the picture rather than in the scene column, and hidden with its scene', () => {
        const document = html([kinetic, term('المريخ')], words(['كان', 'في', 'حياة']), true);

        // Built on the stage root, like the photo credit, not appended to the scene's column.
        expect(document).toContain("const chip = chipText ? el('div', 'termchip', root) : null;");
        // A kind this engine cannot draw is skipped and reported; the chip must not take that path.
        expect(document).toContain("const comps = sc.components.filter((c) => c.kind !== 'term').map((c) => {");
        // Shown and hidden with the scene it belongs to.
        expect(document).toContain("if (s.chip) s.chip.style.display = on ? 'block' : 'none';");
    });
});
