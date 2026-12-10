/**
 * The motion render half is committed in two repositories: the API plans a
 * motion document and this worker draws it. The copies had already drifted
 * (the API carried the crisp transition, the 30s layer-delay clamp and
 * planParts), so they are pinned to one digest now, exactly like the scenes
 * half. tests/motion-version.test.ts recomputes the digest from the files on
 * disk and fails when it does not match, so an edit to either copy without a
 * matching bump cannot pass that repository's own CI.
 *
 * When you change any file in MOTION_ENGINE_FILES, run the test, take the
 * digest it prints for the other repository, and bump the constant in both.
 */
export const MOTION_ENGINE_VERSION = '96093d5647ed01a7';

/** The files the digest covers, in the order it covers them. */
export const MOTION_ENGINE_FILES = [
    'caption-lines.ts',
    'motion.schema.ts',
    'motion-engine.ts',
    'motion-composer.ts',
    'motion-layers.ts',
    'motion-templates.ts',
    'motion-icons.ts',
] as const;
