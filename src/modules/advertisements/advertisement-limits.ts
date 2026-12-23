/**
 * The limits and allow-lists the renderer shares with the API.
 *
 * This file is the single source of truth for the values both sides must agree on: the worker draws
 * a document the API planned, so a limit that differs between them is a render that fails or, worse,
 * draws something the plan did not describe. It is mirrored byte-for-byte in c0c-render-worker and
 * covered by the scenes engine digest, so divergence is a red test rather than a discovery.
 *
 * Anything here must be importable by both sides. Plan, entitlement and API-only constants stay in
 * advertisements.constants.ts, which re-exports these so no call site changes.
 */

export const AD_DIRECTIONS = ['ltr', 'rtl'] as const;

/**
 * Advertisement Design — the plan-shaped limits that are NOT entitlement
 * booleans.
 *
 * The capability matrix lives in `shared/entitlements.ts` (the single plan
 * authority). The numbers below are the proposal recorded in
 * `tasks/advertisement-design/08-PLANS-CREDITS-AND-PERMISSIONS.md` §2 and are
 * deliberately kept beside the feature so a plan change is one reviewable
 * edit. They are enforced server-side; the frontend only renders the values
 * returned by the API.
 */
export const AD_LANGUAGES = ['ar', 'en'] as const;

export const AD_STATUSES = [
    'draft',
    'ready',
    'rendering',
    'completed',
    'failed',
    'archived',
] as const;

export const AD_TYPOGRAPHY_PROFILES = ['latin', 'arabic', 'mixed'] as const;

/**
 * How a video is drawn. `images` is the existing engine (footage, stock stills, motion layers) and
 * is the default everywhere so a project created before this field existed renders exactly as it
 * did. `animation` is the scene engine: typed components, no image search at all. `hybrid` is the
 * same engine with a backdrop photo on the few scenes the planner marks as story.
 */
export const AD_VIDEO_STYLES = ['images', 'animation', 'hybrid'] as const;

export const AD_VISUAL_STYLES = [
    'showcase',
    'promotional',
    'storytelling',
    'educational',
    'cinematic',
    'minimalist',
    'social',
] as const;

export const AUDIO_DRIFT_TOLERANCE_SECONDS = 0.5;

export const DEFAULT_AD_VIDEO_STYLE: (typeof AD_VIDEO_STYLES)[number] = 'images';

export const MAX_LAYERS_PER_SCENE = 24;

/** Highest allowed stacking index for a layer; `motionLayerSchema` enforces it. */
export const MAX_LAYER_Z = 30;

/**
 * The most scenes one composition may carry. Scene count follows the length of
 * the video at one scene per sceneHoldCeilingSec (30s at the top end), so the
 * cap has to cover the longest video the product allows: 3600s / 30s = 120.
 * A 600s video still plans 20, exactly as before.
 */
export const MAX_MOTION_SCENES = 120;

/**
 * Largest narration file the pipeline accepts, from TTS ingest through the render worker.
 * A 10-minute 24 kHz mono WAV is about 30 MB, so 25 and 30 MB caps rejected a full-length
 * voiceover. 64 MB is under Cloudinary's 100 MB single-video limit and covers about 22 minutes.
 *
 * This is a storage limit, not a product limit: a longer narration is kept as its
 * per-segment files (each far under the cap) and the renderer joins them, so the cap
 * is never raised to make room for a long video.
 */
export const MAX_NARRATION_BYTES = 64 * 1024 * 1024;

export const MAX_SCENE_DURATION_SECONDS = 900;

export const MAX_TEXT_LENGTH = 500;

/** Words in one revealed text run (a headline line). */
export const MAX_WORDS_PER_LAYER = 12;

export const MIN_SCENE_DURATION_SECONDS = 0.5;

export const RENDER_HEARTBEAT_STALE_MS = 60_000;

export const RENDER_JOB_STATUSES = [
    'queued',
    'rendering',
    'processing-audio',
    'finalizing',
    'completed',
    'failed',
    'cancelled',
] as const;

export const RENDER_MAX_ATTEMPTS = 2;

export const VOICE_SOURCES = ['existing', 'generated', 'none'] as const;

/**
 * The most words one kinetic row may carry.
 *
 * One constant, read by the scene schema and by the repair pass. Two caps for the same field is how a
 * composition failed on 23 December with `words: Array must contain at most 5 element(s)` after the
 * composer started answering type beats: the row was written by one path and checked by another.
 */
export const KINETIC_WORD_CAP = 5;
