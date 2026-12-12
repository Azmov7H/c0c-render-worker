import { validateScenesProject, type ScenesProject } from './scenes.schema';

/**
 * Which document a render screenshots.
 *
 * The style decides, but a style is a preference and a render is a job that has to finish: when an
 * animation or hybrid ad has no usable scenes project, the render falls back to the composition it
 * still has rather than failing. The fallback is reported, never silent.
 */
export type RenderBuilder = 'motion' | 'scenes';

export interface RenderPlan {
    builder: RenderBuilder;
    /** Present only when the scenes builder was chosen. */
    scenes?: ScenesProject;
    /** Why the style's builder could not be used. Logged; the render continues on the other one. */
    fallbackReason?: string;
}

/** The engine plays until the last scene ends; there is no separate duration field to drift from. */
export const scenesDurationSec = (project: ScenesProject): number =>
    project.scenes.reduce((latest, scene) => Math.max(latest, scene.end), 0);

/** The moment each scene boundary lands, which is what the video validator checks for cuts. */
export const sceneBoundariesSec = (project: ScenesProject): number[] =>
    project.scenes.slice(0, -1).map((scene) => scene.end);

export const planRender = (videoStyle: string, scenesProject: unknown): RenderPlan => {
    // The images style has always been the composition engine, and that does not change here.
    if (videoStyle === 'images') return { builder: 'motion' };
    const parsed = validateScenesProject(scenesProject);
    if (!parsed.ok) {
        return {
            builder: 'motion',
            fallbackReason: `the ${videoStyle} style has no usable scenes project (${parsed.errors
                .slice(0, 3)
                .join('; ')})`,
        };
    }
    return { builder: 'scenes', scenes: parsed.project };
};

/**
 * What the panel says when the style it was asked for cannot be drawn.
 *
 * "No drawn scenes yet" was the whole message, and it left the person guessing: a plan that failed
 * validation looked exactly like a plan that was never made. The reason carries the field that
 * failed, so the sentence names it instead of asking someone to read the log.
 */
const FIELD_NAMES: Record<string, string> = {
    value: 'the number',
    noun: 'the counted thing',
    unit: 'the unit',
    relation: 'the board relation',
    at: 'the cue',
    cause: 'the cause',
    effect: 'the effect',
    line: 'the plate line',
    words: 'the words',
    narration: 'the narration',
    start: 'the scene start',
    end: 'the scene end',
    components: 'the scene contents',
    section: 'the section name',
    scenes: 'the scenes list',
};

export const styleNotDrawableMessage = (style: string, fallbackReason?: string): string => {
    const first = fallbackReason?.match(/^([^:]+):\s*(.*)$/);
    if (!first) {
        return `The ${style} style has no drawn scenes for this advertisement yet. Generate the video again, or choose the image-slides style.`;
    }
    const path = first[1]!.trim();
    const detail = first[2]!.trim();
    const sceneIndex = path.match(/scenes\[(\d+)\]|scenes\.(\d+)/);
    const scene = sceneIndex ? Number(sceneIndex[1] ?? sceneIndex[2]) + 1 : null;
    const last = path.split(/[.\[\]]+/).filter(Boolean).pop() ?? path;
    const field = FIELD_NAMES[last] ?? last;
    const where = scene ? `scene ${scene}, ${field}` : field;
    return `The ${style} style has no drawn scenes for this advertisement yet: ${where} failed the check (${detail}). Generate the video again, or choose the image-slides style.`;
};
