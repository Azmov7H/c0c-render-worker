/**
 * The scenes render half lives in two repositories: the API plans a scenes project, and this worker
 * draws it. The code that draws it cannot be imported from the API here (that repository is
 * private and this one is public, so a package would need a token this workflow does not have), so
 * it is committed in both places.
 *
 * Two copies of one rule is exactly what caused the two render regressions in December: the
 * composition hash learned about videoStyle in one repository and not the other, and every render
 * queued after that failed with COMPOSITION_CHANGED. So the copies are pinned to one version: a
 * digest over the scenes files, in a fixed order. `tests/scenes-version.test.ts` recomputes the
 * digest from the files on disk and fails when it does not match this constant, which means an
 * edit to either copy without a matching bump cannot pass that repository's own CI.
 *
 * When you change any file in SCENES_ENGINE_FILES, run the test, take the digest it prints for the
 * other repository, and bump the constant in both.
 */

export const SCENES_ENGINE_VERSION = 'fbba0f197c0e8ecb';



/** The files the digest covers, in the order it covers them. */
export const SCENES_ENGINE_FILES = [
    'identity.ts',
    'advertisement-limits.ts',
    'caption-lines.ts',
    'render-builder.ts',
    'render-font-assets.ts',
    'scene-backdrops.ts',
    'scene-opening.ts',
    'scene-theme.ts',
    'scenes-engine-assets.ts',
    'scenes-engine.ts',
    'scenes.schema.ts',
    'world-outline.ts',
    // The scene layout budget is drawn by the engine too: a new shared file has to be in the digest.
    'scene-layout.ts',
] as const;

/**
 * A render job carries the scenes engine version the API queued it with. A worker whose copy of the
 * engine is a different version would draw a different video for the same plan, which is how the
 * newspaper filler and the empty notification survived a fix that had already merged. So the worker
 * refuses the job and says both versions: the person reading it at eleven at night is one of us.
 *
 * Absent means the job was queued before the field existed; it is drawn as before rather than
 * failed, because a guard that breaks in-flight renders is worse than the drift it prevents.
 */
export const scenesVersionMismatch = (jobScenesVersion?: string): string | null => {
    if (!jobScenesVersion || jobScenesVersion === SCENES_ENGINE_VERSION) return null;
    return `This job was queued for scenes engine ${jobScenesVersion} and this worker draws ${SCENES_ENGINE_VERSION}. Bring the two repositories back into line, then queue the render again.`;
};
