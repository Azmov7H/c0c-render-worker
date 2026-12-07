import { isAllowedAssetUrl } from './advertisements.constants';
import { SCENES_ENGINE_JS, SCENES_STYLE_CSS } from './scenes-engine-assets';
import { renderFontFaceCss } from './render-font-assets';
import { deriveTheme, themeToCss } from './scene-theme';
import type { ScenesProject } from './scenes.schema';

/**
 * The scene engine's document.
 *
 * One seam for preview and render, exactly like renderMotionHtml: the same HTML is what the worker
 * screenshots and what the preview iframe shows, so a scene cannot look one way in review and
 * another in the file. The document makes no network requests - the engine, its styles and the plan
 * are inline, and a hybrid backdrop is either an allowlisted URL or an already-resolved data URI.
 */
export interface ScenesRenderOptions {
    width: number;
    height: number;
    fps?: number;
    /** Backdrop images resolved by query before the page loads. Anything not allowlisted is dropped. */
    images?: Record<string, string>;
    /** Overrides the plan's own direction, for a preview that must match the ad record. */
    lang?: 'ar' | 'en';
    /**
     * Draw the caption band, default true. When false the band and the progress rule under it are
     * hidden together: a caption turned off must not leave its underline behind on the frame.
     */
    captions?: boolean;
}

const safeImages = (images: Record<string, string> | undefined): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const [query, url] of Object.entries(images ?? {})) {
        if (typeof url === 'string' && (url.startsWith('data:image/') || isAllowedAssetUrl(url))) out[query] = url;
    }
    return out;
};

export const renderScenesHtml = (project: ScenesProject, options: ScenesRenderOptions): string => {
    const lang = options.lang ?? project.language;
    const direction = project.direction;
    // The theme resolves to the variables the engine and stylesheet read; an illegible identity is
    // refused at build time, so this cannot throw inside a render.
    const derived = deriveTheme(project.theme);
    const plan = JSON.stringify(project).replace(/</g, '\\u003c');
    const images = JSON.stringify(safeImages(options.images)).replace(/</g, '\\u003c');
    return `<!doctype html>
<html lang="${lang}" dir="${direction}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=${options.width}, height=${options.height}">
<style>${renderFontFaceCss()}</style>
<style>${themeToCss(derived)}</style>
<style>${SCENES_STYLE_CSS}</style>
<style>html,body{margin:0;padding:0;background:var(--bg);width:${options.width}px;height:${options.height}px;overflow:hidden}#stage{width:${options.width}px;height:${options.height}px}</style>
</head>
<body>
<div id="stage"></div>
<script>window.__PLAN__=${plan};window.__IMAGES__=${images};window.__LOGO__=${JSON.stringify(derived.logo)};window.__CAPTIONS__=${options.captions === false ? 'false' : 'true'};</script>
<script>${SCENES_ENGINE_JS}</script>
</body>
</html>`;
};
