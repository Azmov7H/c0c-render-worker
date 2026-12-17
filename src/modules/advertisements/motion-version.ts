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
export const MOTION_ENGINE_VERSION = 'b6b3f0e15da9c129';

/** The files the digest covers, in the order it covers them. */
export const MOTION_ENGINE_FILES = [
    'caption-lines.ts',
    'motion.schema.ts',
    'motion-engine.ts',
    'motion-composer.ts',
    'motion-layers.ts',
    'motion-templates.ts',
    'motion-icons.ts',
    'term-chip.ts',
] as const;

/**
 * A render job carries the motion engine version the API queued it with. A worker whose copy of the
 * motion files is a different version would draw different frames for the same composition, and the
 * motion half had no run-time check at all: only each repository's own test noticed drift, so a
 * mismatch could ship and look fine until someone watched the video. This refuses the job and names
 * both versions instead - except for the one version before this worker's, which is a deploy still
 * catching up and is drawn with a warning.
 *
 * Absent means the job was queued before the field existed; it is drawn as before rather than
 * failed, because a guard that breaks in-flight renders is worse than the drift it prevents.
 *
 * Every motion engine version that has shipped, oldest first.
 *
 * A job one version behind this worker's is drawn rather than refused: the API stamps a job from the
 * copy Vercel is serving and this worker builds from its own main on every run, so between the two
 * deploys a job legitimately carries the version before this one, and refusing it failed a real
 * render for a change that only added an optional value to a schema.
 *
 * The tolerated version is read from this list rather than written beside it. A literal has nothing
 * keeping it correct: a later bump that forgets to move it would leave the tolerance two versions
 * wide with every assertion still passing, because the tests only ever checked that the named
 * previous version is accepted and a made-up one refused. The test beside this file asserts that the
 * last entry is this worker's version, so a forgotten append fails instead of widening the window.
 *
 * A version whose difference can change the frames must still go to both repositories together: the
 * warning is the signal that the two copies are apart, not permission to leave them apart.
 */
export const MOTION_ENGINE_SHIPPED_VERSIONS = [
    'f4ab14d5bf4b02b8',
    '262c97ce95ad5d2b',
    '85d5d17059bc9b45',
    '21d267a65159a53c',
    // the film's own entrance is capped, so the first frame is a picture rather than a fade
    'b6b3f0e15da9c129',
] as const;

/** The version immediately before this worker's, or null when nothing has shipped before it. */
export const MOTION_ENGINE_PREVIOUS_VERSION: string | null =
    MOTION_ENGINE_SHIPPED_VERSIONS.length > 1
        ? MOTION_ENGINE_SHIPPED_VERSIONS[MOTION_ENGINE_SHIPPED_VERSIONS.length - 2]
        : null;

/** Said out loud when a job is drawn on the previous engine version, so the drift is visible. */
export const motionVersionStale = (jobMotionVersion?: string): string | null =>
    MOTION_ENGINE_PREVIOUS_VERSION && jobMotionVersion === MOTION_ENGINE_PREVIOUS_VERSION
        ? `This job was queued for motion engine ${jobMotionVersion}, the version before this worker's ${MOTION_ENGINE_VERSION}; drawn, because the two deployments are catching up with each other.`
        : null;

export const motionVersionMismatch = (jobMotionVersion?: string): string | null => {
    if (!jobMotionVersion || jobMotionVersion === MOTION_ENGINE_VERSION) return null;
    if (MOTION_ENGINE_PREVIOUS_VERSION && jobMotionVersion === MOTION_ENGINE_PREVIOUS_VERSION) return null;
    return `This job was queued for motion engine ${jobMotionVersion} and this worker draws ${MOTION_ENGINE_VERSION}. Bring the two repositories back into line, then queue the render again.`;
};
