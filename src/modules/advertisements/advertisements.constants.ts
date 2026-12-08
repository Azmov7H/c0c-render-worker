/** Limits and allow-lists the render worker needs. */
export const AD_LANGUAGES = ['ar', 'en'] as const;
export type AdLanguage = (typeof AD_LANGUAGES)[number];

export const AD_DIRECTIONS = ['ltr', 'rtl'] as const;
export type AdDirection = (typeof AD_DIRECTIONS)[number];

export const AD_TYPOGRAPHY_PROFILES = ['latin', 'arabic', 'mixed'] as const;
export type AdTypographyProfile = (typeof AD_TYPOGRAPHY_PROFILES)[number];

export const AD_ASPECT_RATIOS = ['16:9', '9:16', '1:1'] as const;
export type AdAspectRatio = (typeof AD_ASPECT_RATIOS)[number];

/** How a video is drawn. The app writes this onto every render job; the composition hash covers it,
 *  so a job drawn by one engine can never be executed by another. */
export const AD_VIDEO_STYLES = ['images', 'animation', 'hybrid'] as const;
export type AdVideoStyle = (typeof AD_VIDEO_STYLES)[number];
/** A job with no recorded style was queued before the field existed, when everything was images. */
export const DEFAULT_AD_VIDEO_STYLE: AdVideoStyle = 'images';

/** MVP guarantees 16:9 only (OQ-3). The other values stay parseable so an
 *  older row can be read and a render can be refused with a clear error. */
export const MVP_ASPECT_RATIO: AdAspectRatio = '16:9';

export const AD_STATUSES = [
    'draft',
    'ready',
    'rendering',
    'completed',
    'failed',
    'archived',
] as const;
export type AdStatus = (typeof AD_STATUSES)[number];

export const RENDER_JOB_STATUSES = [
    'queued',
    'rendering',
    'processing-audio',
    'finalizing',
    'completed',
    'failed',
    'cancelled',
] as const;
export type RenderJobStatus = (typeof RENDER_JOB_STATUSES)[number];

export const RESOLUTION_DIMENSIONS: Record<
    '720p' | '1080p',
    { width: number; height: number }
> = {
    '720p': { width: 1280, height: 720 },
    '1080p': { width: 1920, height: 1080 },
};

export const MAX_AD_IMAGES = 4;
/**
 * Keep in step with bake: scene count follows the video's length at one scene
 * per 30s ceiling, so the cap covers the longest video the product allows
 * (3600s / 30s = 120). The worker only validates what bake sends.
 */
export const MAX_MOTION_SCENES = 120;
export const MAX_LAYERS_PER_SCENE = 24;
/** Highest allowed stacking index for a layer; `motionLayerSchema` enforces it. */
export const MAX_LAYER_Z = 30;
export const MAX_KEYFRAMES_PER_LAYER = 20;
export const MAX_TEXT_LENGTH = 500;
/** Words in one revealed text run (a headline line). */
export const MAX_WORDS_PER_LAYER = 12;
export const MIN_SCENE_DURATION_SECONDS = 0.5;
export const MAX_SCENE_DURATION_SECONDS = 900;
export const AUDIO_DRIFT_TOLERANCE_SECONDS = 0.5;
export const RENDER_HEARTBEAT_STALE_MS = 60_000;
export const RENDER_MAX_ATTEMPTS = 2;

/**
 * The source URLs the renderer is allowed to fetch. Cloudinary is the
 * canonical store; Unsplash is hotlinked by contract (never re-hosted).
 * Anything else is rejected at composition validation, which is the SSRF
 * boundary for the worker.
 */
export const ALLOWED_ASSET_HOSTS = [
    'res.cloudinary.com',
    'images.unsplash.com',
    'plus.unsplash.com',
    'dashscope.aliyuncs.com',
    'dashscope-intl.aliyuncs.com',
    // DashScope result files are served from regional OSS buckets.
    'oss-ap-southeast-1.aliyuncs.com',
    'oss-cn-beijing.aliyuncs.com',
] as const;

export const isAllowedAssetUrl = (value: string): boolean => {
    try {
        const url = new URL(value);
        if (url.protocol !== 'https:') return false;
        return ALLOWED_ASSET_HOSTS.some(
            (host) => url.hostname === host || url.hostname.endsWith(`.${host}`)
        );
    } catch {
        return false;
    }
};

export const AD_PLATFORMS = [
    'reels-instagram',
    'reels-facebook',
    'tiktok',
    'shorts-youtube',
    'youtube',
    'general',
] as const;
export type AdPlatform = (typeof AD_PLATFORMS)[number];

export const AD_VISUAL_STYLES = [
    'showcase',
    'promotional',
    'storytelling',
    'educational',
    'cinematic',
    'minimalist',
    'social',
] as const;
export type AdVisualStyle = (typeof AD_VISUAL_STYLES)[number];

export const VOICE_SOURCES = ['existing', 'generated', 'none'] as const;
export type VoiceSource = (typeof VOICE_SOURCES)[number];

/**
 * `generated` is deliberately excluded: it must go through the entitled,
 * idempotent, priced POST /voice/generate route. Allowing it on PATCH would
 * bypass that middleware chain while still reaching the same D8-gated code.
 */
export const SET_VOICE_SOURCES = ['existing', 'none'] as const;
export type SetVoiceSource = (typeof SET_VOICE_SOURCES)[number];

/**
 * Largest narration file the pipeline accepts, from TTS ingest through the render worker.
 * A 10-minute 24 kHz mono WAV is about 30 MB, so 25 and 30 MB caps rejected a full-length
 * voiceover. 64 MB is under Cloudinary's 100 MB single-video limit and covers about 22 minutes.
 */
export const MAX_NARRATION_BYTES = 64 * 1024 * 1024;
