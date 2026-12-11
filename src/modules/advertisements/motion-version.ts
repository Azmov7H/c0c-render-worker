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
export const MOTION_ENGINE_VERSION = 'f4ab14d5bf4b02b8';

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

/**
 * A render job carries the motion engine version the API queued it with. A worker whose copy of the
 * motion files is a different version would draw different frames for the same composition, and the
 * motion half had no run-time check at all: only each repository's own test noticed drift, so a
 * mismatch could ship and look fine until someone watched the video. This refuses the job and names
 * both versions instead.
 *
 * Absent means the job was queued before the field existed; it is drawn as before rather than
 * failed, because a guard that breaks in-flight renders is worse than the drift it prevents.
 */
export const motionVersionMismatch = (jobMotionVersion?: string): string | null => {
    if (!jobMotionVersion || jobMotionVersion === MOTION_ENGINE_VERSION) return null;
    return `This job was queued for motion engine ${jobMotionVersion} and this worker draws ${MOTION_ENGINE_VERSION}. Bring the two repositories back into line, then queue the render again.`;
};
