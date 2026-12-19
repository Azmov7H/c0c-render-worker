import { undrawableFromValidation } from './scene-refusal';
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

/**
 * How an absent plan is named.
 *
 * A plan that was never produced and a plan that failed its own checks are different faults with
 * different fixes, and they used to read the same: the validator was handed `undefined` and answered
 * "(root): Required", which looks like a missing field inside a plan and sent everyone looking for
 * one. A missing plan is named as a missing plan.
 */
export const NO_SCENES_PLAN = 'no scenes plan';

export interface RenderPlanOptions {
    /** Why the planner produced nothing, when the advertisement recorded it. */
    plannerFailure?: string | null;
}

export const planRender = (
    videoStyle: string,
    scenesProject: unknown,
    options: RenderPlanOptions = {}
): RenderPlan => {
    // The images style has always been the composition engine, and that does not change here.
    if (videoStyle === 'images') return { builder: 'motion' };
    // A figure part's coordinates are clamped before the plan is validated: a stored plan carries
    // whatever the planner wrote, and a fractional x refused the whole film here, before preparation
    // could repair anything. Geometry is the platform's fact, not the model's.
    const clampPart = (value: unknown, low: number, high: number, fallback: number): number => {
        const n = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
        return Math.min(high, Math.max(low, n));
    };
    const rawScenes = (scenesProject as { scenes?: Array<{ components?: Array<{ kind?: string; props?: Record<string, unknown> }> }> } | null)?.scenes;
    const clamped = Array.isArray(rawScenes)
        ? {
              ...(scenesProject as Record<string, unknown>),
              scenes: rawScenes.map((scene) => ({
                  ...scene,
                  components: (scene.components ?? []).map((component) => {
                      if (component?.kind !== 'figure') return component;
                      const props = component.props ?? {};
                      if (!Array.isArray(props.parts)) return component;
                      return {
                          ...component,
                          props: {
                              ...props,
                              parts: (props.parts as Array<Record<string, unknown>>).map((part) => ({
                                  ...part,
                                  x: clampPart(part.x, 0, 100, 50),
                                  y: clampPart(part.y, 0, 100, 50),
                                  scale: clampPart(part.scale, 0.2, 1.4, 0.8),
                              })),
                          },
                      };
                  }),
              })),
          }
        : scenesProject;
    const parsed = validateScenesProject(clamped);
    if (!parsed.ok) {
        if (scenesProject === undefined || scenesProject === null) {
            const failure = (options.plannerFailure ?? '').trim();
            return {
                builder: 'motion',
                fallbackReason: failure
                    ? `${NO_SCENES_PLAN}: the ${videoStyle} style has none, because the planner failed (${failure})`
                    : `${NO_SCENES_PLAN}: the ${videoStyle} style has none, and no failure was recorded`,
            };
        }
        // A plan that exists and breaks the engine's own rules is refused, not drawn by the other
        // engine. It used to fall back to the motion renderer, which returned a film: a plausible
        // one, not the one the person asked for, with nothing on screen to say so. On 18 Dec that
        // silently replaced a scenes film with an 82-second motion film because one scene carried a
        // number its caption contradicted. An error is honest; a substitution is not.
        const scenes = (scenesProject as { scenes?: { id?: string }[] } | null)?.scenes ?? [];
        throw undrawableFromValidation(parsed.errors[0] ?? 'the plan does not validate', scenes);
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
    // A plan that was never made is not a field that failed a check: saying so sends people looking
    // for a field inside a plan that does not exist.
    if (fallbackReason?.startsWith(NO_SCENES_PLAN)) {
        const detail = fallbackReason.slice(NO_SCENES_PLAN.length).replace(/^[:\s]+/, '').trim();
        return `The ${style} style has no scenes plan for this advertisement${detail ? `: ${detail}` : ''}. Until it is planned again, the video is drawn by the motion engine.`;
    }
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
