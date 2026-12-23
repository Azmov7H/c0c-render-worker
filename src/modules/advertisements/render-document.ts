import { planRender, scenesDurationSec } from './render-builder';
import type { ScenesProject } from './scenes.schema';

/**
 * Which document a render draws, and how long it must be.
 *
 * Kept as one pure function so the choice can be tested without a browser, a queue or a database.
 * The worker used to have no choice to make: it always drew the motion composition, so a job queued
 * for hybrid or animation completed and produced the images video with nothing saying so. When the
 * render path is wired to this function, the scenes branch is the new behaviour and the motion
 * branch is exactly what every existing video does today.
 */
export interface RenderDocumentChoiceInput {
    /** The style the job was queued with. A missing style is images, as everywhere else. */
    videoStyle?: string;
    /** The advertisement's stored scenes plan, if it has one. */
    scenesProject?: unknown;
    /** The motion composition's own length, before any branded intro. */
    motionTotalDurationSec: number;
    /** The branded intro the motion engine prepends; zero when the ad has no brand. */
    introSec: number;
    /** Why the planner produced nothing, when the advertisement recorded it. */
    plannerFailure?: string | null;
}

export interface RenderDocumentChoice {
    kind: 'scenes' | 'motion';
    /** The length the finished video must be. */
    durationSec: number;
    /** How much of that length is the branded intro. The scenes engine draws its own brand, so zero. */
    introSec: number;
    /** The plan to draw, present only when kind is scenes. */
    scenes?: ScenesProject;
    /** Why a style that asked for scenes is drawing the composition instead. */
    fallbackReason?: string;
}

export const chooseRenderDocument = (input: RenderDocumentChoiceInput): RenderDocumentChoice => {
    const plan = planRender(input.videoStyle ?? 'images', input.scenesProject, {
        plannerFailure: input.plannerFailure ?? null,
    });
    if (plan.builder === 'scenes' && plan.scenes) {
        const scenes = plan.scenes;
        return {
            kind: 'scenes',
            durationSec: scenesDurationSec(scenes),
            introSec: 0,
            scenes,
        };
    }
    return {
        kind: 'motion',
        durationSec: input.motionTotalDurationSec + input.introSec,
        introSec: input.introSec,
        ...(plan.fallbackReason ? { fallbackReason: plan.fallbackReason } : {}),
    };
};

/**
 * A render that asked for a drawn style and would draw the motion composition instead.
 *
 * The composition is not a worse version of the film the composer wrote. It is a different film, and
 * it arrives looking finished: on 23 Dec the plan was gone by the time the worker claimed the job,
 * so the worker drew the slideshow, completed the job as a success and reported a fallback reason
 * that nobody reads before watching. The person got a substitute for the video they asked for and
 * nothing on it said so. A refusal is honest and costs nothing; the substitute costs a render and
 * the trust that the panel shows the film it promised.
 *
 * Pure, so the sentence and the decision can be tested without a queue, a browser or a database.
 */
export interface ScenesPlanRefusal {
    code: 'SCENES_PLAN_INCOMPLETE';
    message: string;
}

export const scenesPlanRefusal = (input: {
    videoStyle?: string;
    /** From the document choice: the style asked for scenes and there was no usable plan. */
    fallbackReason?: string;
    /** From the chunk: a chunk of a drawn style carries no window of its own. */
    forcedMotionReason?: string;
    /** The planner's own failure, as the advertisement recorded it. */
    plannerFailure?: string | null;
}): ScenesPlanRefusal | null => {
    const reason = input.fallbackReason ?? input.forcedMotionReason;
    if (!reason) return null;
    const style = input.videoStyle && input.videoStyle !== 'images' ? input.videoStyle : 'animation';
    const recorded = (input.plannerFailure ?? '').trim();
    // The planner's own words when it left one ("The video composition took too long to generate"),
    // because that is the sentence a person can act on: it says whether asking again will help.
    const detail = recorded || reason;
    return {
        code: 'SCENES_PLAN_INCOMPLETE',
        message:
            `Nothing was rendered: the plan for this ${style} video did not finish, so there is no ` +
            `drawing to make the film from (${detail}). Ask for the plan again - the scenes are planned ` +
            `in slices, so a second pass continues where the first stopped - and then start the render.`,
    };
};

/**
 * The length a merge job validates the joined video against.
 *
 * A merge has no scenes window of its own: it joins what the chunks drew, so the length it must
 * match is the length of the document those chunks drew. It used to be `motion.totalDurationSec +
 * introSec` whatever was drawn, which measured a 346.0s scenes video against 348.4s and failed the
 * merge on 72 frames that were never part of it.
 */
export const mergeDurationSec = (input: RenderDocumentChoiceInput): number =>
    chooseRenderDocument(input).durationSec;

/**
 * The document itself, built from the choice.
 *
 * The builders are passed in rather than imported so this stays pure and so a test can prove the
 * one thing that must not change: for the images style the returned string is exactly what the
 * motion builder produced, byte for byte, with the same options it was given before this seam
 * existed.
 */
export interface RenderDocumentHtmlInput {
    choice: RenderDocumentChoice;
    /** Builds the motion document with the caller's own options, untouched. */
    motionHtml: () => string;
    /** Builds the scenes document for a plan. */
    scenesHtml: (scenes: ScenesProject) => string;
}

export const renderDocumentHtml = (input: RenderDocumentHtmlInput): string =>
    input.choice.kind === 'scenes' && input.choice.scenes
        ? input.scenesHtml(input.choice.scenes)
        : input.motionHtml();
