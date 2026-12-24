// The limits and allow-lists both sides share live in one mirrored file; re-exported so every
// existing import keeps working.
export * from './advertisement-limits';

// The type aliases below are derived from the lists in that file.
import {
    AD_DIRECTIONS,
    AD_LANGUAGES,
    AD_STATUSES,
    AD_TYPOGRAPHY_PROFILES,
    AD_VIDEO_STYLES,
    AD_VISUAL_STYLES,
    MAX_MOTION_SCENES,
    RENDER_JOB_STATUSES,
    VOICE_SOURCES,
} from './advertisement-limits';

export type AdLanguage = (typeof AD_LANGUAGES)[number];

export type AdDirection = (typeof AD_DIRECTIONS)[number];

export type AdTypographyProfile = (typeof AD_TYPOGRAPHY_PROFILES)[number];

export const AD_ASPECT_RATIOS = ['16:9', '9:16', '1:1'] as const;
export type AdAspectRatio = (typeof AD_ASPECT_RATIOS)[number];

export type AdVideoStyle = (typeof AD_VIDEO_STYLES)[number];

/** MVP guarantees 16:9 only (OQ-3). The other values stay parseable so an
 *  older row can be read and a render can be refused with a clear error. */
export const MVP_ASPECT_RATIO: AdAspectRatio = '16:9';

export type AdStatus = (typeof AD_STATUSES)[number];

export type RenderJobStatus = (typeof RENDER_JOB_STATUSES)[number];

export const RESOLUTION_DIMENSIONS: Record<
    '720p' | '1080p',
    { width: number; height: number }
> = {
    '720p': { width: 1280, height: 720 },
    '1080p': { width: 1920, height: 1080 },
};

export const MAX_AD_IMAGES = 4;
export const MAX_KEYFRAMES_PER_LAYER = 20;

/**
 * The source URLs the renderer is allowed to fetch. Cloudinary is the
 * canonical store; Unsplash is hotlinked by contract (never re-hosted).
 * Anything else is rejected at composition validation, which is the SSRF
 * boundary for the worker.
 */
export const ALLOWED_ASSET_HOSTS = [
    'res.cloudinary.com',
    'images.unsplash.com',
    // The second backdrop provider. Hotlinked like Unsplash's, never re-hosted.
    'images.pexels.com',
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

export type AdVisualStyle = (typeof AD_VISUAL_STYLES)[number];

export type VoiceSource = (typeof VOICE_SOURCES)[number];

/**
 * `generated` is deliberately excluded: it must go through the entitled,
 * idempotent, priced POST /voice/generate route. Allowing it on PATCH would
 * bypass that middleware chain while still reaching the same D8-gated code.
 */
export const SET_VOICE_SOURCES = ['existing', 'none'] as const;
export type SetVoiceSource = (typeof SET_VOICE_SOURCES)[number];

