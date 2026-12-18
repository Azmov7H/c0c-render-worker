import { isAllowedAssetUrl } from './advertisements.constants';
import { WORLD_LAND_PATH } from './world-outline';
import { SCENE_SHARES_JS } from './scene-layout';
import { SCENES_ENGINE_JS, SCENES_STYLE_CSS } from './scenes-engine-assets';
import { renderFontFaceCss } from './render-font-assets';
import { deriveTheme, themeToCss } from './scene-theme';
import type { SceneOpening } from './scene-opening';
import type { ScenesProject } from './scenes.schema';
import { termChipText } from './term-chip';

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
    /**
     * The channel's own mark, top right on the picture.
     *
     * The project's identity, not ours: the reference a person sent carries the channel's own small
     * white label in the corner of every shot. Absent means no mark is drawn rather than a placeholder
     * - a frame with nothing to put there should not carry our chrome instead.
     */
    mark?: string | null;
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
/* The caption band carries its own ground, near-opaque, so the worst pixel behind the type is the band
   and not whatever the scene happens to be doing underneath it. A scrim under the type costs nothing;
   a scrim over the whole frame costs the picture. */
#stage.banded .caps{background:color-mix(in srgb,var(--bg) 97%,transparent)}
#stage.banded .caps .on{text-shadow:none}
</style>`
            : '';
    const markText = String(options.mark ?? '').trim().slice(0, 28);
    /**
     * The mark is a sibling of the stage, not a child of it: the engine rebuilds the stage's contents
     * on every seek, so a mark inside it would be dropped on the next frame. Outside it, it is drawn
     * once and stays on the picture for the whole video, across every scene.
     */
    const markCss = markText
        ? `<style>#channel-mark{position:absolute;top:2.6%;right:2.6%;max-width:32%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;z-index:900;font-family:var(--font-display);font-size:${Math.round((options.height * 26) / 1080)}px;font-weight:700;color:#fff;text-shadow:0 1px 6px rgba(0,0,0,.55),0 0 14px rgba(0,0,0,.35);pointer-events:none}</style>`
        : '';
    const markHtml = markText ? `<div id="channel-mark" aria-hidden="true">${escapeOpening(markText)}</div>` : '';
    /**
     * The term chips, one per scene, decided here rather than in the page.
     *
     * The rule needs nothing the plan does not already carry (the scene's term and the words the
     * caption will say), so it is resolved at build time by the same function the motion engine
     * calls, and the page only shows and hides the element it is given. A scene with no term, or a
     * scene whose caption already says the word, gets no element at all - not an empty pill.
     */
    const chipScale = Math.sqrt((options.width / 576) * (options.height / 1024));
    // Keep an overlay caption below the term lane too. In banded and caption-free frames
    // the same fixed gap is measured from the corresponding picture edge instead.
    const pictureBottom = sceneBottomPx || Math.round(options.height * 0.2083);
    const chipBottom = Math.max(pictureBottom, options.captions !== false && bandPx === 0
        ? Math.round(options.height * 0.23) : 0) + Math.round(26 * chipScale);
    const chips = project.scenes
        .map((scene) => {
            const term = (scene.components.find((component) => component.kind === 'term') as
                | { props?: { text?: string } }
                | undefined)?.props?.text;
            const caption = scene.words.map((word) => String(word[0])).join(' ');
            const text = termChipText(term, caption, options.captions !== false);
            return text
                ? `<div class="termchip" data-chip="${escapeOpening(scene.id)}" aria-hidden="true" style="font-size:${Math.round(22 * chipScale)}px;bottom:${chipBottom}px">${escapeOpening(text)}</div>`
                : '';
        })
        .filter(Boolean)
        .join('');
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
${bandCss}${markCss}${openingCss}<style>html,body{margin:0;padding:0;background:var(--bg);width:${options.width}px;height:${options.height}px;overflow:hidden}#stage{width:${options.width}px;height:${options.height}px}</style>
</head>
<body>
<div id="stage"${bandPx > 0 ? ' class="banded"' : ''}></div>
${markHtml}
${chips}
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
