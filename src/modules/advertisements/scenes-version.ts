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
export const SCENES_ENGINE_VERSION = '33ea2b6831968803';

/** The files the digest covers, in the order it covers them. */
export const SCENES_ENGINE_FILES = [
    'render-builder.ts',
    'render-font-assets.ts',
    'scene-backdrops.ts',
    'scene-theme.ts',
    'scenes-engine-assets.ts',
    'scenes-engine.ts',
    'scenes.schema.ts',
] as const;
