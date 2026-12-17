/**
 * The composition limits a scene planner has to satisfy, gathered for the prompt.
 *
 * These are planner-facing text, not engine behaviour, so they live outside the shared scenes
 * engine on purpose: the engine files are hash-pinned across two repositories and a prompt string
 * has no business moving that hash.
 *
 * The prompt used to restate these numbers in prose and drifted: it described a two-part figure at
 * 0.7 each as full-frame while the validator computes 19.85% and rejects it at the 20% floor, and
 * the three second hold rule was never stated at all. Every such guess costs a model retry inside a
 * request budget. The numbers are imported here from the checks that enforce them, and the prompt
 * interpolates this object at build time, so a limit cannot fall out of step with the rule that
 * grades it. A new limit added to a validator belongs in this object on the same commit.
 */
import {
    FIGURE_PART_FOOTPRINT,
    figurePartFootprint,
    MAX_PLAN_HOLD_SECONDS,
    MIN_FIGURE_AREA,
    MIN_FIGURE_MOVE_SECONDS,
    MIN_SCENE_FOR_HOLD_SECONDS,
} from './scenes.schema';

/**
 * What share of the frame a drawn figure should aim for, as opposed to the share below which it is
 * refused.
 *
 * The minimum was doing two jobs. A figure at the default scale covers 13%, which passes nothing and
 * is refused, but a figure at 0.9 covers 20.25% and passed: six drawn scenes of the sky ad each
 * shipped as one small icon in the middle of a plate with most of the frame empty, and every check
 * was green. The minimum is a floor, not a target, so the target is stated and the repair scales a
 * thin figure up to it rather than the validator learning to accept a bigger pile.
 */
export const FIGURE_TARGET_AREA = 0.4;

export const PLANNER_VISIBLE_RULES = {
    minFigureArea: MIN_FIGURE_AREA,
    figureTargetArea: FIGURE_TARGET_AREA,
    figurePartFootprint: FIGURE_PART_FOOTPRINT,
    // Per part count: one part fills the frame, n parts share it. The prompt reads this, so it can
    // never ask for a coverage the renderer cannot draw.
    figurePartFootprintFor: figurePartFootprint,
    minFigureMoveSeconds: MIN_FIGURE_MOVE_SECONDS,
    maxHoldSeconds: MAX_PLAN_HOLD_SECONDS,
    minSceneForHoldSeconds: MIN_SCENE_FOR_HOLD_SECONDS,
    boardRelations: ['place', 'time', 'quantity', 'change', 'cause'] as const,
    processRelations: ['fission', 'explosion'] as const,
} as const;
