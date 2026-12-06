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
