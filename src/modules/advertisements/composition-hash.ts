import { createHash } from 'crypto';

import { DEFAULT_AD_VIDEO_STYLE } from './advertisements.constants';
import { stableStringify, type MotionProject } from './motion.schema';

/**
 * The composition hash covers the builder too: the same timeline drawn by the images engine and by
 * the scene engine are two different videos, and a job rendered with the wrong one must fail the
 * hash check rather than quietly produce the other style. This is the app's hash exactly, so a job
 * queued there and executed here agrees on the same digest.
 */
export const compositionHash = (
    motion: MotionProject,
    videoStyle: string = DEFAULT_AD_VIDEO_STYLE
): string => createHash('sha256').update(`${videoStyle}:${stableStringify(motion)}`).digest('hex');

/** The digest this worker wrote before the style was part of the hash. */
const legacyCompositionHash = (motion: MotionProject): string =>
    createHash('sha256').update(stableStringify(motion)).digest('hex');

/**
 * A queued job carries the digest its queueing side computed. Two shapes exist in the queue: the
 * current one, which covers the style, and the bare digest from jobs queued before the style
 * existed. Both pin the same composition bytes, so a queue that spans the change keeps rendering
 * instead of failing every job it holds with COMPOSITION_CHANGED.
 */
export const compositionHashMatches = (
    motion: MotionProject,
    expected: string,
    videoStyle?: string
): boolean =>
    compositionHash(motion, videoStyle ?? DEFAULT_AD_VIDEO_STYLE) === expected ||
    legacyCompositionHash(motion) === expected;

/**
 * A scenes chunk is pinned by the same idea taken over the scenes project the app queued, not over
 * the motion timeline: the chunk draws a window of the plan, so the motion digest says nothing about
 * it. The prefix and the style come from the API's own hash, byte for byte.
 */
export const scenesCompositionHash = (project: unknown, videoStyle: string = DEFAULT_AD_VIDEO_STYLE): string =>
    createHash('sha256').update(`scenes:${videoStyle}:${stableStringify(project)}`).digest('hex');

/**
 * Whether a queued job still matches the document it was queued from.
 *
 * The app queues every job with the motion digest, including jobs that carry a drawn scenes
 * override, so the override's own digest is an additional way to match rather than a replacement
 * for it. Comparing the scenes digest alone rejected every animation and hybrid job seconds after
 * it queued, before it drew a frame, while images jobs carried no override and passed.
 */
export const queuedCompositionMatches = (
    motion: MotionProject,
    scenesOverride: unknown,
    expected: string,
    videoStyle?: string
): boolean =>
    compositionHashMatches(motion, expected, videoStyle) ||
    (scenesOverride ? scenesCompositionHashMatches(scenesOverride, expected, videoStyle) : false);

/** Whether a queued scenes job still matches the plan this worker would draw. */
export const scenesCompositionHashMatches = (
    project: unknown,
    expected: string,
    videoStyle?: string
): boolean => scenesCompositionHash(project, videoStyle ?? DEFAULT_AD_VIDEO_STYLE) === expected;
