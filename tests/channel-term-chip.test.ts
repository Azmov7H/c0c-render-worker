import { describe, expect, it } from 'vitest';

import { renderScenesHtml } from '../src/modules/advertisements/scenes-engine';
import { SCENES_SCHEMA_VERSION, sceneComponentSchema } from '../src/modules/advertisements/scenes.schema';

/**
 * The term chip on a scenes video.
 *
 * The rule itself lives in term-chip.ts and is tested once in term-chip.test.ts, because both engines
 * call it. This file is about the scenes document honouring it: the chip is decided when the document
 * is built, so what ships is an element per legal scene and nothing at all for an illegal one - a
 * scene with no term, or a scene whose caption already says the word.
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

const kinetic = { kind: 'kinetic', props: { words: [{ text: 'كلمة', at: 0 }] } };
const term = (text: string) => ({ kind: 'term', props: { text } });
const words = (list: string[]) => list.map((w, i) => [w, i * 0.4, i * 0.4 + 0.4]);
const chipsOf = (document: string) =>
    [...document.matchAll(/<div class="termchip" data-chip="([^"]+)"[^>]*>([^<]*)<\/div>/g)].map((m) => ({ scene: m[1], text: m[2] }));

describe('the term chip on a scenes video', () => {
    it('is its own component kind, so it is legal on a scene with no other component', () => {
        expect(sceneComponentSchema.safeParse(term('المريخ')).success).toBe(true);
        // A chip is a label: it has no room for a sentence.
        expect(sceneComponentSchema.safeParse(term('x'.repeat(25))).success).toBe(false);
    });

    it('is drawn on a scene whose captions are off', () => {
        const document = html([kinetic, term('المريخ')], words(['كان', 'في', 'حياة', 'على', 'المريخ']), false);

        // The narration says the word; with the captions off nothing on the picture does.
        expect(chipsOf(document)).toEqual([{ scene: 's1', text: 'المريخ' }]);
    });

    it('is not drawn when the caption on the picture already says its word', () => {
        const said = html([kinetic, term('المريخ')], words(['كان', 'في', 'حياة', 'على', 'المريخ']), true);
        const unsaid = html([kinetic, term('المريخ')], words(['كان', 'في', 'حياة', 'على', 'الكوكب']), true);

        expect(chipsOf(said)).toEqual([]);
        expect(chipsOf(unsaid)).toEqual([{ scene: 's1', text: 'المريخ' }]);
    });

    it('is a legal no-op on a scene with no term, and never an empty pill', () => {
        const document = html([kinetic], words(['كان', 'في', 'حياة']), false);

        expect(chipsOf(document)).toEqual([]);
        // No element at all: the page only knows how to look one up, it never creates one.
        expect(document).not.toContain('class="termchip"');
    });

    it('sits bottom centre as a dark pill in white bold, above the strip', () => {
        const document = html([kinetic, term('المريخ')], words(['كان', 'في', 'حياة']), false);

        expect(document).toMatch(/\.termchip\{[^}]*left:50%/);
        expect(document).toMatch(/\.termchip\{[^}]*translateX\(-50%\)/);
        expect(document).toMatch(/\.termchip\{[^}]*background:rgba\(8,10,14,\.82\)/);
        expect(document).toMatch(/\.termchip\{[^}]*color:#fff/);
        expect(document).toMatch(/\.termchip\{[^}]*font-weight:700/);
        expect(document).toMatch(/\.termchip\{[^}]*border-radius:999px/);
        // Its foot is measured from the picture's own bottom edge: the strip is added on top of it.
        const withBand = renderScenesHtml(plan([kinetic, term('المريخ')], words(['كان', 'في']), false), {
            width: 1080,
            height: 1920,
            fps: 30,
            captions: false,
            captionBandPx: 300,
            mark: null,
        });
        expect(withBand).not.toMatch(/data-chip="s1"[^>]*bottom:0px/);
    });

    it('is shown and hidden with its own scene, not left on the frame', () => {
        const document = html([kinetic, term('المريخ')], words(['كان', 'في', 'حياة']), false);

        expect(document).toContain("const chip = document.querySelector('[data-chip=\"' + sc.id + '\"]');");
        // The hide moved inside the block that measures the chip's lane, so the assertion follows the
        // rule rather than the line it used to sit on.
        expect(document).toContain("chip.style.display = 'none';");
        expect(document).toContain("if (s.chip) s.chip.style.display = on ? 'block' : 'none';");
        // The chip is drawn on the picture, not laid out in the scene column.
        expect(document).toContain("const comps = sc.components.filter((c) => c.kind !== 'term').map((c) => {");
    });
});
