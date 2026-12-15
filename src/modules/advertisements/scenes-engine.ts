import { isAllowedAssetUrl } from './advertisements.constants';
import { WORLD_LAND_PATH } from './world-outline';
import { SCENE_SHARES_JS } from './scene-layout';
import { SCENES_ENGINE_JS, SCENES_STYLE_CSS } from './scenes-engine-assets';
import { renderFontFaceCss } from './render-font-assets';
import { deriveTheme, themeToCss } from './scene-theme';
import type { SceneOpening } from './scene-opening';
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
    /**
     * The strip under the picture the caption is drawn in, in px, or absent/0 for a caption over the
     * picture.
     *
     * The app decides it from the frame and the person's setting, exactly as it does for the motion
     * engine, so the two engines cannot disagree about where the picture ends. Absent keeps every
     * caller that never asked for a strip on the caption it had - the preview and the thumbnail among
     * them - rather than silently reserving a fifth of their frame.
     */
    captionBandPx?: number;
    /**
     * Play the document instead of holding its first frame.
     *
     * The engine is seek-driven because the worker asks it for one frame at a time, so a document
     * left alone sits at t=0 - which is before the first component has arrived, and reads as a black
     * screen. The preview surface is the one place a person looks at it, so it asks for playback;
     * the worker never does.
     */
    autoplay?: boolean;
    /**
     * The branded opening drawn before scene one. Omitted, the document opens straight onto the
     * first scene, which is what every existing caller gets.
     */
    opening?: SceneOpening;
}

const safeImages = (images: Record<string, string> | undefined): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const [query, url] of Object.entries(images ?? {})) {
        if (typeof url === 'string' && (url.startsWith('data:image/') || isAllowedAssetUrl(url))) out[query] = url;
    }
    return out;
};

const escapeOpening = (value: string): string =>
    value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const renderScenesHtml = (project: ScenesProject, options: ScenesRenderOptions): string => {
    const lang = options.lang ?? project.language;
    const direction = project.direction;
    // The theme resolves to the variables the engine and stylesheet read; an illegible identity is
    // refused at build time, so this cannot throw inside a render.
    const derived = deriveTheme(project.theme);
    const plan = JSON.stringify(project).replace(/</g, '\\u003c');
    const images = JSON.stringify(safeImages(options.images)).replace(/</g, '\\u003c');
    const opening = options.opening
        ? JSON.stringify(options.opening).replace(/</g, '\\u003c')
        : 'null';
    /**
     * The reserved strip, and the picture height that follows from it.
     *
     * Resolved before the document is written, because the band decides where the scene column ends:
     * a band drawn afterwards would leave the scene running underneath the caption. No caption drawn
     * means no band at all - the picture takes the strip back instead of leaving an empty letterbox
     * where the words used to be, and the frame keeps its size either way.
     */
    const bandPx =
        options.captions === false
            ? 0
            : Math.max(0, Math.min(Math.round(options.captionBandPx ?? 0), Math.round(options.height / 2)));
    /** The frame's own margin, which the picture falls back to when no band is drawn. */
    const edgePx = Math.round(options.height * 0.047);
    /**
     * Where the picture ends, in px from the bottom of the frame.
     *
     * A band takes exactly its own height, so the picture stops where the caption starts. With
     * captions off the strip goes back to the picture and only the frame's own margin is left. A
     * caller that asked for no band keeps the engine's proportional inset, which is the look every
     * preview and thumbnail has today.
     */
    const sceneBottomPx = bandPx > 0 ? bandPx : options.captions === false ? edgePx : 0;
    const bandCss =
        bandPx > 0
            ? `<style>
#stage.banded .caps .pill{background:none;box-shadow:none;-webkit-backdrop-filter:none;backdrop-filter:none;border-radius:0;color:var(--text)}
</style>`
            : '';
    const openingCss = options.opening
        ? `<style>
#opening{position:absolute;inset:0;display:none;flex-direction:column;align-items:center;justify-content:center;gap:18px;background:var(--bg);z-index:60;text-align:center;padding:0 8%}
#opening .o-rule{width:120px;height:4px;background:var(--accent);transform-origin:center}
#opening .o-brand{font-family:var(--font-display);font-size:64px;font-weight:700;color:var(--text);line-height:1.05}
#opening .o-title{font-family:var(--font-display);font-size:38px;color:var(--text);opacity:.72;line-height:1.2;max-width:90%}
#opening.on{display:flex}
</style>`
        : '';
    return `<!doctype html>
<html lang="${lang}" dir="${direction}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=${options.width}, height=${options.height}">
<style>${renderFontFaceCss()}</style>
<style>${themeToCss(derived)}</style>
<style>${SCENES_STYLE_CSS}</style>
${bandCss}${openingCss}<style>html,body{margin:0;padding:0;background:var(--bg);width:${options.width}px;height:${options.height}px;overflow:hidden}#stage{width:${options.width}px;height:${options.height}px}</style>
</head>
<body>
<div id="stage"${bandPx > 0 ? ' class="banded"' : ''}></div>
${options.opening ? `<div id="opening"><div class="o-rule"></div><div class="o-brand">${escapeOpening(options.opening.brand)}</div>${options.opening.title && options.opening.title !== options.opening.brand ? `<div class="o-title">${escapeOpening(options.opening.title)}</div>` : ''}</div>` : ''}
<script>window.__OPENING__=${opening};window.__WORLD__=${JSON.stringify(WORLD_LAND_PATH)};window.__PLAN__=${plan};window.__IMAGES__=${images};window.__LOGO__=${JSON.stringify(derived.logo)};window.__CAPTIONS__=${options.captions === false ? 'false' : 'true'};window.__CAP_BAND__=${bandPx};window.__SCENE_BOTTOM__=${sceneBottomPx};</script>
<script>${SCENE_SHARES_JS}</script>
<script>${SCENES_ENGINE_JS}</script>
${options.autoplay ? `<script>(function(){
  var start = null;
  function step(now) {
    if (start === null) start = now;
    var total = window.__DURATION__ || 1;
    window.__seek(((now - start) / 1000) % total);
    requestAnimationFrame(step);
  }
  function begin() { requestAnimationFrame(step); }
  if (window.__ready) begin(); else { var tries = 0; var wait = setInterval(function(){ if (window.__ready || ++tries > 100) { clearInterval(wait); begin(); } }, 50); }
})();</script>` : ''}
</body>
</html>`;
};
