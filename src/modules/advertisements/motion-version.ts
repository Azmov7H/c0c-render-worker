/**
 * The motion render half lives in two repositories: the API plans a motion document and this worker
 * draws it. The scenes half has been pinned to a digest on both sides since the December regressions;
 * the motion half was pinned only in the API, so nothing here would have noticed a motion file
 * changing upstream. This is the missing half of that gate.
 *
 * `tests/motion-version.test.ts` recomputes the digest from the files on disk and fails when it does
 * not match this constant, so an edit to either copy without a matching bump cannot pass that
 * repository's own test run.
 *
 * When you change any file in MOTION_ENGINE_FILES, run the test, take the digest it prints for the
 * other repository, and bump the constant in both.
 */
export const MOTION_ENGINE_VERSION = '8f5874ca00db2524';

/** The files the digest covers, in the order it covers them. */
export const MOTION_ENGINE_FILES = [
    'motion.schema.ts',
    'motion-engine.ts',
    'motion-composer.ts',
    'motion-layers.ts',
    'motion-templates.ts',
    'motion-icons.ts',
] as const;
