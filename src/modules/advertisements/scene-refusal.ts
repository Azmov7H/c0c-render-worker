import { UnprocessableEntityError } from '../../core/errors';

/**
 * A film the engine cannot draw is the client's problem to fix, and it has to arrive as one.
 *
 * Three times on 17 Dec a preparation refusal was thrown as a plain Error, so the route boundary
 * answered `500 INTERNAL_ERROR "An unexpected error occurred"`: the app told the user the server had
 * faulted, the panel said nothing about which scene was blank, and a request that should have been a
 * 4xx took the render route down with it. The refusal itself was right; what it looked like was not.
 *
 * One code, one shape, so every refusal reads the same wherever it is raised: the code a client
 * branches on, a message that names the scene and what to do about it, and the machine fields a log
 * or a test can read without parsing prose.
 */
export const SCENES_UNDRAWABLE = 'SCENES_UNDRAWABLE';
/** The narration could not be measured onto the scenes, so the words would sit on the wrong pictures. */
export const SCENES_TIMELINE_UNMEASURABLE = 'SCENES_TIMELINE_UNMEASURABLE';

export interface SceneRefusal {
    /** The scene that could not be drawn, by the id the plan and the logs use. */
    sceneId?: string;
    /** Its position in the film, 1-based, as the panel numbers it. */
    sceneNumber?: number;
    /** Every scene that refused, when the refusal is about a set of them. */
    sceneIds?: string[];
    /** What went wrong in the plan's own terms, for the log and the tests. */
    reason: string;
    /** What the panel says: which scene, why, and what the user can do about it. */
    message: string;
}

/**
 * The refusal, in a shape both repositories can raise.
 *
 * This file ships to the worker as well as the API (it is in the scenes pin set), and the two
 * repositories' UnprocessableEntityError do not take the same arguments: the API's takes details as
 * a third argument, the worker's takes a code and nothing else. Details are attached after
 * construction so one file compiles in both, which is what lets the worker refuse a film rather than
 * draw it with the other engine.
 */
export class SceneUndrawableError extends UnprocessableEntityError {
    public readonly details: Record<string, unknown>;

    constructor(refusal: SceneRefusal, code: string = SCENES_UNDRAWABLE) {
        super(refusal.message, code);
        this.details = {
            sceneId: refusal.sceneId,
            sceneNumber: refusal.sceneNumber,
            sceneIds: refusal.sceneIds,
            reason: refusal.reason,
        };
    }
}

/** How the panel names a scene: the number it shows, with the plan's id in brackets. */
export const sceneLabel = (sceneNumber: number, sceneId: string): string => `Scene ${sceneNumber} (${sceneId})`;

/**
 * A refusal about one scene, with the same sentence shape every time.
 *
 * The fix line says what the platform could not do and what it is doing about it. It used to say
 * "Edit that scene, or re-plan the film, then render again", which handed the platform's own job
 * back to the person reading it: the scene is empty because a search found nothing, not because they
 * wrote it wrong.
 */
export const sceneUndrawable = (
    scene: { id: string; number: number },
    problem: string,
    fix = 'Nothing is drawn for that frame, so the film stops here rather than shipping a hole; a new plan asks the composer for a picture the library can find.'
): SceneUndrawableError =>
    new SceneUndrawableError({
        sceneId: scene.id,
        sceneNumber: scene.number,
        reason: problem,
        message: `${sceneLabel(scene.number, scene.id)} could not be drawn: ${problem}. ${fix}`,
    });

/** A refusal about the plan as a whole, where no single scene is the cause. */
export const filmUndrawable = (
    problem: string,
    fix = 'The film stops here rather than shipping a hole; a new plan asks the composer for one the engine can draw.'
): SceneUndrawableError =>
    new SceneUndrawableError({
        reason: problem,
        message: `This film cannot be drawn: ${problem}. ${fix}`,
    });

/**
 * A validator error names a scene by index (`scenes.3.words: ...`), which is a position in an array,
 * not something a person can look at. Turn it into the same sentence every other refusal uses, with
 * the number the panel shows and the plan's own id.
 */
export const undrawableFromValidation = (
    error: string,
    scenes: ReadonlyArray<{ id?: string }>
): SceneUndrawableError => {
    const match = /^scenes\.(\d+)\.([^:]+):\s*(.*)$/.exec(error.trim());
    if (!match) return filmUndrawable(`the plan it prepared breaks the engine's own rules (${error})`);
    const index = Number(match[1]);
    const scene = scenes[index];
    return sceneUndrawable(
        { id: String(scene?.id ?? `#${index + 1}`), number: index + 1 },
        `it breaks the engine's own rules (${match[2]}: ${match[3]})`
    );
};
