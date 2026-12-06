import { DEFAULT_AD_VIDEO_STYLE } from './advertisements.constants';

/**
 * A job that asked for scenes and drew the composition is a silent downgrade.
 *
 * The advertisement can carry `videoStyle: "hybrid"` or `"animation"` while this worker has no
 * scenes engine, so the job completes, reports success, and the MP4 is the images composition.
 * Nothing said so, and a hybrid test that looked only at the job status passed. This notice is
 * the one thing that makes the downgrade visible: it is logged for every job whose requested
 * style is not images, with the reason it fell back.
 *
 * It never changes what is rendered.
 */
export interface StyleFallbackNotice {
    event: 'render_style_fallback';
    /** The style the job asked for. */
    videoStyle: string;
    /** What the worker actually drew. Only motion exists here today. */
    drew: 'motion';
    /** Whether the advertisement had a scenes project the worker could have drawn. */
    scenesProjectPresent: boolean;
    reason: string;
}

export const styleFallbackNotice = (
    videoStyle: string | undefined,
    scenesProjectPresent: boolean
): StyleFallbackNotice | null => {
    const requested = videoStyle ?? DEFAULT_AD_VIDEO_STYLE;
    if (requested === DEFAULT_AD_VIDEO_STYLE) return null;
    return {
        event: 'render_style_fallback',
        videoStyle: requested,
        drew: 'motion',
        scenesProjectPresent,
        reason: scenesProjectPresent
            ? 'this worker has no scenes engine, so the composition was drawn instead'
            : 'the advertisement has no scenes project, so the composition was drawn instead',
    };
};
