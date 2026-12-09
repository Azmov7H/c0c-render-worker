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
    const plan = planRender(input.videoStyle ?? 'images', input.scenesProject);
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
