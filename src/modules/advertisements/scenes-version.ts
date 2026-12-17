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
/**
 * Every version this engine has shipped, newest first.
 *
 * A bump means adding the new digest at the top; nothing is removed. The worker reads the entry
 * under the head as the one version it may still accept from a job queued a release behind, so the
 * history has to be the real one rather than a string typed in beside the constant.
 */
export const SCENES_ENGINE_VERSION_HISTORY = [
    '26b7c18065099406', // a part's size follows the part count: 0.8 for one, 1/sqrt(n) for more
    'a9561c904b0b8f7d', // the part fills its plate: footprint 0.8, the limit the frame sets
    'e629605a05fd696e', // a part is drawn from the one footprint constant, at 0.62 rather than 0.45
    '8ff534984dea131f', // a caption word appears when the voice reaches it, not with its clause
    'f93259363f80b918', // a stated number appears at its value, never counting through numbers nobody said
    'a53954f6e8d657ff', // no scene counter on a film, a mark that repeats the title is not drawn, a channel moves its own accent
    'c8e17356793a38b9', // the figure frame's maxHeight line is gone; fitScene owns the budget
    'bbb3eaaf52006526', // a figure is drawn in the picture area, not a strip inside it
    '9bf0c6e2c17c3e0b', // figure coverage is the union of the parts, not their sum
    '94412926eb767ce5', // guard the optional cause glyph and fit the whole scene headline
    'f0ab77635544a673', // reserve room for the channel mark and term chip
    'da88e4b1e17150e9', // a plan that was never produced is named as that
    'c74c12f7c0c3ad0d', // the drawn scale follows the frame's shape, not its width alone
    '803e5c0b9daedbce', // the caption is drawn in a strip under the picture
    'ab2b08cc290b80fc', // the plate follows the plan's direction
    '80b1ed0ae28f0f4a', // board glyphs and moving elements
    'bea355210d45f775', // the six reviewer fixes
    '54000efd071e48a9', // board node gradient
    'fbba0f197c0e8ecb', // scenes preview autoplay
] as const;

export const SCENES_ENGINE_VERSION: string = SCENES_ENGINE_VERSION_HISTORY[0];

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
    'scene-layout.ts',
    'term-chip.ts',
] as const;

/**
 * The fields every scenes job carries, written once. The worker refuses a job queued on a different
 * copy of the scenes engine, so the version has to ride on every job, and the chunk spec spreads
 * this same object into each chunk rather than rebuilding it per path.
 */
export const scenesJobFields = <I>(identity: I): { identity: I; scenesVersion: string } => ({
    identity,
    scenesVersion: SCENES_ENGINE_VERSION,
});
