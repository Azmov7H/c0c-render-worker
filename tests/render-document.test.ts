import { describe, expect, it } from 'vitest';

import {
    chooseRenderDocument,
    mergeDurationSec,
    renderDocumentHtml,
    scenesPlanRefusal,
} from '../src/modules/advertisements/render-document';
import { SCENES_SCHEMA_VERSION, type Scene } from '../src/modules/advertisements/scenes.schema';

/**
 * The fixture is the shape the API's planner test uses for a plan the planner can emit
 * (tests/unit/scenes-schema.test.ts in c0c-bake), so this test is checking against what the
 * planner actually produces rather than against something invented here.
 */
const words = (n: number): [string, number, number][] =>
    Array.from({ length: n }, (_, i) => [`word${i}`, i * 0.4, i * 0.4 + 0.35] as [string, number, number]);

const scene = (over: Partial<Scene> = {}): Scene =>
    ({
        id: 's1',
        section: 'القصة',
        start: 0,
        end: 8,
        narration: 'نص',
        words: words(6),
        components: [{ kind: 'kinetic', props: { words: [{ text: 'مرحبا', at: 0 }], size: 84 } }],
        ...over,
    }) as Scene;

const plannedScenesProject = {
    version: SCENES_SCHEMA_VERSION,
    language: 'ar',
    direction: 'rtl',
    topic: 'topic',
    theme: {
        name: 'fixture',
        background: '#0b0b0b',
        surface: '#141414',
        surfaceRaised: '#2a2a2a',
        accent: '#22c55e',
        positive: '#22c55e',
        warning: '#f59e0b',
        danger: '#ef4444',
        text: '#fafafa',
        textMuted: '#a1a1aa',
        displayFont: 'Noto Sans Arabic',
        monoFont: 'DejaVu Sans Mono',
    },
    scenes: [scene(), scene({ id: 's2', start: 8, end: 15, narration: 'نص تانٍ' })],
};

describe('choosing the document a render draws', () => {
    it('draws the composition for the images style, exactly as every video does today', () => {
        const choice = chooseRenderDocument({
            videoStyle: 'images',
            scenesProject: plannedScenesProject,
            motionTotalDurationSec: 26,
            introSec: 2.4,
        });

        expect(choice.kind).toBe('motion');
        expect(choice.durationSec).toBeCloseTo(28.4);
        expect(choice.introSec).toBeCloseTo(2.4);
        expect(choice.fallbackReason).toBeUndefined();
        expect(choice.scenes).toBeUndefined();
    });

    it('measures a scenes render by the plan, not by the composition it is not drawing', () => {
        // The last throwaway render: both chunks drew a 346.0s plan and the merge measured the
        // joined video against the 348.4s composition, so 72 frames that never existed in this
        // video were counted as missing and the merge died after both chunks had rendered.
        const choice = chooseRenderDocument({
            videoStyle: 'hybrid',
            scenesProject: plannedScenesProject,
            motionTotalDurationSec: 348.4,
            introSec: 2.4,
        });

        expect(choice.kind).toBe('scenes');
        // The plan's own length, not the composition's and not the composition plus an intro.
        expect(choice.durationSec).toBe(15);
        expect(Math.ceil(choice.durationSec * 30)).toBe(450);
        expect(Math.ceil(348.4 * 30)).toBe(10452);
        expect(Math.abs(450 - 10452)).toBeGreaterThan(Math.round(30 * 0.1));

        // The merge's own answer, and what the old inline formula gave for the same job.
        expect(mergeDurationSec({
            videoStyle: 'hybrid',
            scenesProject: plannedScenesProject,
            motionTotalDurationSec: 348.4,
            introSec: 2.4,
        })).toBe(15);
        expect(348.4 + 2.4).toBeCloseTo(350.8);
    });

    it('treats a missing style as images', () => {
        const choice = chooseRenderDocument({
            scenesProject: plannedScenesProject,
            motionTotalDurationSec: 12,
            introSec: 0,
        });

        expect(choice.kind).toBe('motion');
        expect(choice.durationSec).toBe(12);
    });

    it('draws the scenes plan for a hybrid ad that has one, with no branded intro', () => {
        const choice = chooseRenderDocument({
            videoStyle: 'hybrid',
            scenesProject: plannedScenesProject,
            motionTotalDurationSec: 26,
            introSec: 2.4,
        });

        expect(choice.kind).toBe('scenes');
        expect(choice.scenes?.scenes).toHaveLength(2);
        // The engine plays to the last scene end; the intro is not prepended to a scenes render.
        expect(choice.durationSec).toBe(15);
        expect(choice.introSec).toBe(0);
        expect(choice.fallbackReason).toBeUndefined();
    });

    it('names a missing plan as missing, which the worker then refuses to draw', () => {
        const choice = chooseRenderDocument({
            videoStyle: 'hybrid',
            motionTotalDurationSec: 26,
            introSec: 2.4,
        });

        // The choice still answers "motion" because that is the only document it has. What changed on
        // 23 Dec is what the worker does with that answer: it refuses (scenesPlanRefusal) instead of
        // drawing the composition. This test used to say "falls back to the composition".
        expect(choice.kind).toBe('motion');
        expect(choice.durationSec).toBeCloseTo(28.4);
        // A plan that was never produced is named as missing, not as a field that failed a check.
        expect(choice.fallbackReason).toContain('no scenes plan');
        expect(choice.fallbackReason).not.toContain('(root): Required');
    });

    it('refuses a stored plan that is not a valid scenes project, instead of drawing the composition', () => {
        // This test used to expect a motion film with a reason attached: a plan that broke the
        // engine's own rules was drawn by the other engine. That substitution is the one the person
        // has rejected twice, so the plan is now refused and the composition is never drawn.
        expect(() =>
            chooseRenderDocument({
                videoStyle: 'animation',
                scenesProject: { version: SCENES_SCHEMA_VERSION, scenes: [] },
                motionTotalDurationSec: 20,
                introSec: 0,
            })
        ).toThrow(/cannot be drawn/i);
    });

    it('hands back exactly the motion document for an images job', () => {
        const choice = chooseRenderDocument({
            videoStyle: 'images',
            scenesProject: plannedScenesProject,
            motionTotalDurationSec: 26,
            introSec: 2.4,
        });
        const motionDocument = '<!doctype html><html>the composition</html>';
        let scenesBuilt = false;

        const html = renderDocumentHtml({
            choice,
            motionHtml: () => motionDocument,
            scenesHtml: () => {
                scenesBuilt = true;
                return '<!doctype html><html>scenes</html>';
            },
        });

        // Byte-identical, and the same duration and intro the motion path had before this seam.
        expect(html).toBe(motionDocument);
        expect(scenesBuilt).toBe(false);
        expect(choice.durationSec).toBeCloseTo(28.4);
        expect(choice.introSec).toBeCloseTo(2.4);
    });

    it('builds the scenes document for a hybrid ad that carries a plan', () => {
        const choice = chooseRenderDocument({
            videoStyle: 'hybrid',
            scenesProject: plannedScenesProject,
            motionTotalDurationSec: 26,
            introSec: 2.4,
        });

        const html = renderDocumentHtml({
            choice,
            motionHtml: () => '<!doctype html><html>the composition</html>',
            scenesHtml: (scenes) => `<!doctype html><html>${scenes.scenes.length} scenes</html>`,
        });

        expect(html).toBe('<!doctype html><html>2 scenes</html>');
    });
});

describe('a chunk of a scenes video', () => {
    it('draws only the window it was handed, and its length is the window, not the video', () => {
        // The splitter hands each chunk a project of just its own scenes, shifted to zero. The
        // document that gets drawn must be that window: two scenes, 15 seconds, not the 600 second
        // video it came from.
        const chunkProject = {
            ...plannedScenesProject,
            scenes: [scene(), scene({ id: 's2', start: 8, end: 15, narration: 'نص تانٍ' })],
        };
        const choice = chooseRenderDocument({
            videoStyle: 'hybrid',
            scenesProject: chunkProject,
            motionTotalDurationSec: 600,
            introSec: 0,
        });

        expect(choice.kind).toBe('scenes');
        expect(choice.durationSec).toBeCloseTo(15);
        expect(choice.scenes?.scenes).toHaveLength(2);
    });

    it('draws the motion composition when a chunk carries no scenes window', () => {
        // A chunk job with nothing of its own must not fall back to the ad's whole project: with no
        // window it draws the composition, which is what chunked motion renders have always done.
        const choice = chooseRenderDocument({
            videoStyle: 'images',
            scenesProject: undefined,
            motionTotalDurationSec: 50,
            introSec: 0,
        });

        expect(choice.kind).toBe('motion');
        expect(choice.durationSec).toBe(50);
    });
});

/**
 * The refusal that keeps a substitute off the screen.
 *
 * On 23 Dec the plan was gone by the time the worker claimed the job, the worker drew the motion
 * composition, and the job completed as a success: a finished-looking film that was not the one the
 * composer wrote. These cases pin the refusal to the exact conditions that produced it.
 */
describe('refusing to draw a substitute for a plan that is not there', () => {
    it('refuses a hybrid ad whose plan is missing, and says so in words a person can act on', () => {
        const choice = chooseRenderDocument({
            videoStyle: 'hybrid',
            scenesProject: undefined,
            motionTotalDurationSec: 64,
            introSec: 2.4,
        });
        expect(choice.kind).toBe('motion');

        const refusal = scenesPlanRefusal({ videoStyle: 'hybrid', fallbackReason: choice.fallbackReason });
        expect(refusal?.code).toBe('SCENES_PLAN_INCOMPLETE');
        expect(refusal?.message).toContain('Nothing was rendered');
        expect(refusal?.message).toContain('did not finish');
        expect(refusal?.message).toContain('hybrid');
    });

    it('carries the planner\'s own failure, so the sentence says whether asking again will help', () => {
        const choice = chooseRenderDocument({
            videoStyle: 'animation',
            scenesProject: undefined,
            motionTotalDurationSec: 40,
            introSec: 0,
            plannerFailure: 'the planner failed: The video composition took too long to generate',
        });
        const refusal = scenesPlanRefusal({
            videoStyle: 'animation',
            fallbackReason: choice.fallbackReason,
            plannerFailure: 'the planner failed: The video composition took too long to generate',
        });
        expect(refusal?.message).toContain('took too long to generate');
    });

    it('refuses a chunk of a drawn style that carries no window of its own', () => {
        const refusal = scenesPlanRefusal({
            videoStyle: 'hybrid',
            forcedMotionReason: 'chunk 2/3 of a hybrid ad carries no scenes window of its own',
        });
        expect(refusal?.code).toBe('SCENES_PLAN_INCOMPLETE');
        expect(refusal?.message).toContain('did not finish');
    });

    it('does not refuse a plan that is there, or the images style that never asked for one', () => {
        const drawn = chooseRenderDocument({
            videoStyle: 'hybrid',
            scenesProject: plannedScenesProject,
            motionTotalDurationSec: 26,
            introSec: 0,
        });
        expect(drawn.kind).toBe('scenes');
        expect(
            scenesPlanRefusal({ videoStyle: 'hybrid', ...(drawn.fallbackReason ? { fallbackReason: drawn.fallbackReason } : {}) })
        ).toBeNull();

        const images = chooseRenderDocument({
            videoStyle: 'images',
            scenesProject: undefined,
            motionTotalDurationSec: 26,
            introSec: 0,
        });
        expect(images.kind).toBe('motion');
        expect(
            scenesPlanRefusal({ videoStyle: 'images', ...(images.fallbackReason ? { fallbackReason: images.fallbackReason } : {}) })
        ).toBeNull();
    });
});
