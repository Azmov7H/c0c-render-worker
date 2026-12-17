import type { MotionLayer, MotionProject, MotionScene } from './motion.schema';
import { applyCreativeDirectionToMotion } from './creative-direction';
import { cleanSceneLayers, keepImageAboveBackdrop } from './motion-layers';
import type { Identity } from './identity';
import { MOTION_ICON_PATHS } from './motion-icons';
import { renderFontFaceCss } from './render-font-assets';
import { captionLines, captionWordGroups, wordKey, type CaptionTimedWord } from './caption-lines';
import { termChipText } from './term-chip';

/**
 * A4-M — the pure motion engine.
 *
 * One HTML document is produced from the typed composition. The preview embeds
 * it in a sandboxed iframe; the worker loads the same document in Chromium and
 * calls `window.__seek(t)` before each screenshot. Preview and render therefore
 * share the exact evaluator — the only difference is whether the player loop
 * runs.
 *
 * Security properties:
 *  - user/model text is HTML-escaped once, at generation;
 *  - colours and URLs were validated by the composition schema;
 *  - no `eval`, no `innerHTML` from user data, no generated JavaScript;
 *  - the document contains no network calls beyond `<img src>` for allowlisted
 *    assets.
 */
export interface MotionRenderOptions {
    width: number;
    height: number;
    fps: number;
    autoplay: boolean;
    watermark: boolean;
    /** BCP-47 tag for the document; defaults to the composition language. */
    lang?: string;
    /**
     * Captions to burn in, from the narration's own word timings. Omitted keeps the output
     * unchanged: the engine falls back to the sentences it lifted out of the scenes, which is how
     * every caller that never asked about captions has always drawn them.
     *
     * `false` is not the same as omitted. It means the ad asked for no captions, and a caption band
     * drawn anyway is a setting that does not do anything: no band, and no fallback either.
     */
    captions?: CaptionChunk[] | false;
    /**
     * Draw the narration as type over the picture. Off unless the ad asks for it: the caption band
     * is where narration goes, and a sentence set at headline size is a text slide, not a video.
     */
    onVideoText?: boolean;
    /**
     * Optional brand identity. When present the document gains an animated
     * background, an intro card and a progress bar, and every scene and
     * caption is shifted by the intro length. Omitted, the output is unchanged.
     */
    identity?: Identity;
    /** Title shown on the intro card; defaults to the identity brand name. */
    introTitle?: string;
    /**
     * Height of a reserved caption band under the picture, in pixels.
     *
     * The caption used to be drawn over the image. Ali asked for it under the picture instead: the
     * frame keeps its size, the picture gives up a strip at the bottom, and the narration sits in
     * that strip on the theme's own ground. Zero or omitted keeps the overlay exactly, which is what
     * every caller that never asks for a band gets.
     *
     * The band is drawn only when a caption is drawn: `captions: false` takes the full frame back
     * rather than leaving an empty strip behind.
     */
    captionBandPx?: number;
    /** Intro length in seconds (default 2.4); only used with `identity`. */
    introSec?: number;
    /**
     * Which opening the identity gets. Channels do not open the same way: a documentary opens on a
     * quiet stamp of its own name, a fast channel slams its title in, and a plain ad keeps the card.
     * Omitted, the card is drawn, so every existing caller keeps its output.
     */
    opening?: OpeningStyle;
}

/** The opening templates an identity can be drawn with. */
export const OPENING_STYLES = ['card', 'stamp', 'slam'] as const;
export type OpeningStyle = (typeof OPENING_STYLES)[number];

export interface CaptionChunk {
    startSec: number;
    endSec: number;
    text: string;
}

/**
 * Text longer than this is a sentence, not a design element.
 *
 * A scene paragraph of narration is a text slide: it is small, it sits on the photography, and it
 * reads as a slide at any phone size. Sentence-length text belongs in the caption track, which is
 * where a video puts narration; the kinetic headline and the chip labels stay exactly as they are.
 */
export const SENTENCE_TEXT_CHARS = 60;

export const isSentenceText = (value: unknown): boolean => {
    if (typeof value !== 'string') return false;
    const text = value.trim();
    return text.length > SENTENCE_TEXT_CHARS && /\s/u.test(text);
};

/**
 * The caption line rule lives in one place, `caption-lines.ts`, because the scenes engine draws the
 * same captions and must not carry a second copy of it. Re-exported here for the callers and tests
 * that reach it through the motion engine.
 */
export { captionLines, captionWordGroups };

export interface CaptionWordTiming {
    token: string;
    startSec: number;
    endSec: number;
}

/**
 * Splits each voiced segment into caption chunks.
 *
 * A line's window comes from the spoken timings of the words it carries, so it appears when it is
 * said rather than at an even share of the segment. A line whose words match no token falls back to
 * that even share, which is what every line used to do: an estimate is better than a missing
 * caption, but it is the reason the text did not follow the voice.
 */
export const buildCaptionChunks = (
    segments: ReadonlyArray<{ startSec: number; endSec: number; text: string }> | undefined,
    wordTimings?: ReadonlyArray<CaptionWordTiming>
): CaptionChunk[] => {
    const tokens = (wordTimings ?? []).map((word) => ({ key: wordKey(word.token), startSec: word.startSec, endSec: word.endSec }));
    let cursor = 0;
    const out: CaptionChunk[] = [];
    for (const seg of segments ?? []) {
        const words = String(seg.text ?? '').split(/\s+/).filter(Boolean);
        const span = seg.endSec - seg.startSec;
        if (!words.length || !(span > 0)) continue;
        // Each caption word takes the next token that spells it, in order. Tokens that spell nothing
        // here are skipped, and the search stops once the tokens are past the end of the segment.
        // A word no token spells keeps its even share of the segment, which reads as no pause, so it
        // never attracts a line break of its own.
        const total = words.length;
        const timed = words.map((word, index) => {
            const key = wordKey(word);
            for (let i = cursor; i < tokens.length; i += 1) {
                if (tokens[i].startSec > seg.endSec + 1) break;
                if (tokens[i].key === key) {
                    cursor = i + 1;
                    return { text: word, start: tokens[i].startSec, end: tokens[i].endSec };
                }
            }
            return {
                text: word,
                start: seg.startSec + (span * index) / total,
                end: seg.startSec + (span * (index + 1)) / total,
            };
        });
        // Lines end on the pauses the words actually have, not on a punctuation mark the transcript
        // does not carry and not on a character count.
        for (const group of captionLines(timed)) {
            const startSec = group[0].start;
            const endSec = Math.max(group[group.length - 1].end, startSec + 0.2);
            out.push({ startSec, endSec, text: group.map((word) => word.text).join(' ') });
        }
    }
    return out;
};

/**
 * Caption chunks from the plan that will actually be drawn, word for word, in its own clock.
 *
 * The pill used to be chunked from the advertisement's raw analysis, beside a scenes document that
 * had been prepared separately - so the picture could follow measured word times while the caption
 * still followed an even spread of the analysis, and the two disagreed by seconds. A scene's caption
 * cannot disagree with the scene's start if both come from the same document.
 *
 * The plan's words are `[text, start, end]` in the drawn clock. A word with no width keeps a floor
 * of a fifth of a second so a line can never collapse to nothing.
 */
export const buildCaptionChunksFromPlan = (
    scenes: ReadonlyArray<{ words?: unknown }> | undefined
): CaptionChunk[] => {
    const timed: CaptionTimedWord[] = [];
    for (const scene of scenes ?? []) {
        for (const word of Array.isArray(scene.words) ? scene.words : []) {
            if (!Array.isArray(word)) continue;
            const text = String(word[0] ?? '').trim();
            const start = Number(word[1]);
            const end = Number(word[2]);
            if (!text || !Number.isFinite(start) || !Number.isFinite(end)) continue;
            timed.push({ text, start, end: Math.max(end, start + 0.2) });
        }
    }
    if (!timed.length) return [];
    timed.sort((a, b) => a.start - b.start);
    return captionLines(timed).map((group) => ({
        startSec: Number(group[0].start.toFixed(3)),
        endSec: Number(Math.max(group[group.length - 1].end, group[0].start + 0.2).toFixed(3)),
        text: group.map((word) => word.text).join(' '),
    }));
};

/** Caption chunks for one block of narration spoken across a scene's own span. */
const sceneCaptionChunks = (text: string, startSec: number, durationSec: number): CaptionChunk[] => {
    const groups = captionWordGroups(text);
    const words = String(text ?? '').split(/\s+/).filter(Boolean);
    if (!groups.length || !(durationSec > 0)) return [];
    const out: CaptionChunk[] = [];
    let used = 0;
    for (const group of groups) {
        const start = startSec + (durationSec * used) / words.length;
        used += group.length;
        const end = startSec + (durationSec * used) / words.length;
        out.push({ startSec: Number(start.toFixed(3)), endSec: Number(end.toFixed(3)), text: group.join(' ') });
    }
    return out;
};

/** A hook reads as a title, not as a paragraph: the first clause, cut at a word boundary. */
const TITLE_MAX_CHARS = 62;
const titleOf = (text: string): string => {
    const clean = text.trim().replace(/\s+/gu, ' ');
    if (clean.length <= TITLE_MAX_CHARS) return clean;
    const cut = clean.slice(0, TITLE_MAX_CHARS);
    const at = cut.lastIndexOf(' ');
    return (at > 24 ? cut.slice(0, at) : cut).replace(/[،,.:;؛]+$/u, '').trim();
};

/**
 * The title box: inside the frame, above the caption band, never taller than a quarter of it, so a
 * long hook cannot grow down into the subtitles.
 */
const TITLE_MAX_HEIGHT_PCT = 26;
const titleBox = (position: { x: number; y: number; width: number; height: number }) => {
    const height = Math.min(position.height, TITLE_MAX_HEIGHT_PCT);
    return {
        ...position,
        width: Math.min(position.width, 88),
        y: clamp(position.y, 8, CAPTION_BAND_TOP_PCT - height - 6),
        height,
    };
};

/**
 * Takes sentence-length text out of the scenes and returns it as captions.
 *
 * Deterministic: the test is the text itself (>60 characters with a space), never the model's role
 * or a guess about intent. Short text - the kinetic headline tokens, the chip labels, the badges -
 * keeps its current behaviour, and a scene that has both keeps its short layers and contributes
 * only its sentence to the caption track.
 */
export const liftSentenceLayers = (
    motion: MotionProject,
    offsetSec = 0,
    options: { keepTitle?: boolean } = {}
): { motion: MotionProject; captions: CaptionChunk[] } => {
    // A title cut from the sentence is the same words the caption band carries a moment later, and
    // cut at a word boundary it reads as a broken sentence ("...fundamentally changed how we
    // build"). It is only kept when the ad asked for its narration as type (`onVideoText`), which
    // is the one case where the picture is meant to carry the words.
    const keepTitle = options.keepTitle === true;
    const captions: CaptionChunk[] = [];
    let cursor = offsetSec;
    let changed = false;
    const scenes = motion.scenes.map((scene) => {
        const start = cursor;
        cursor += scene.durationSec;
        // The scene keeps one line as its own title. A photo with only a subtitle strip under it is a
        // text slider, not a video: the hook belongs on screen as type, the spoken line belongs in
        // the caption band, and the two bands never meet.
        let titled = false;
        let sceneChanged = false;
        const kept: typeof scene.layers = [];
        for (const layer of scene.layers) {
            if (layer.type !== 'text' || !isSentenceText(layer.text)) {
                kept.push(layer);
                continue;
            }
            const text = String(layer.text ?? '').trim();
            const spokenFrom = start + clamp(safeNumber(layer.delaySec ?? 0), 0, 30);
            const remaining = Math.max(0.4, scene.durationSec - (spokenFrom - start));
            captions.push(...sceneCaptionChunks(text, spokenFrom, remaining));
            changed = true;
            sceneChanged = true;
            if (titled || !keepTitle) continue;
            titled = true;
            kept.push({ ...layer, role: 'headline', text: titleOf(text), position: titleBox(layer.position) });
        }
        return sceneChanged ? { ...scene, layers: kept } : scene;
    });
    return { motion: changed ? { ...motion, scenes } : motion, captions };
};

const HTML_ESCAPES: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
};

export const escapeHtml = (value: string): string =>
    String(value).replace(/[&<>"']/g, (character) => HTML_ESCAPES[character] ?? character);

const clamp = (value: number, min: number, max: number): number =>
    Math.min(max, Math.max(min, value));

const safeNumber = (value: number, fallback = 0): number =>
    Number.isFinite(value) ? value : fallback;

const fontStack = (language: 'ar' | 'en'): string =>
    language === 'ar'
        ? "'Noto Sans Arabic', 'Segoe UI', Tahoma, sans-serif"
        : "'Inter', 'Segoe UI', Helvetica, Arial, sans-serif";

/** Smallest readable size (in 1080p units) for running text; models sometimes ask for tiny text. */
const MIN_READABLE_SIZE: Partial<Record<NonNullable<MotionLayer['role']>, number>> = { body: 52, caption: 36 };

const roleFontSize = (layer: MotionLayer): number => {
    // The floor has to apply to a layer with no role too: an unroled paragraph was exactly the one
    // that escaped it and came out at 38/1080, unreadable on a phone.
    const floor = layer.role
        ? MIN_READABLE_SIZE[layer.role] ?? 0
        : isSentenceText(layer.text)
          ? MIN_READABLE_SIZE.body ?? 0
          : 0;
    if (layer.style?.fontSize) {
        return Math.max(layer.style.fontSize, floor);
    }
    if (!layer.role && floor > 0) return floor;
    switch (layer.role) {
        case 'headline':
            return 72;
        case 'label':
            return 28;
        case 'caption':
            return 24;
        case 'badge':
            return 24;
        case 'body':
        default:
            return 38;
    }
};

const shapeRadius = (layer: MotionLayer): string => {
    if (layer.style?.borderRadius !== undefined) return `${layer.style.borderRadius}%`;
    switch (layer.shape) {
        case 'circle':
            return '50%';
        case 'rounded':
            return '24px';
        case 'blob':
            return '42% 58% 61% 39% / 45% 38% 62% 55%';
        case 'line':
            return '2px';
        default:
            return '18px';
    }
};

const layerContent = (layer: MotionLayer, direction: MotionScene['direction']): string => {
    const style = layer.style ?? {};
    if (layer.type === 'image') {
        const url = escapeHtml(layer.assetUrl ?? '');
        const alt = escapeHtml(layer.assetAlt ?? '');
        return `<img class="ad-image" src="${url}" alt="${alt}" draggable="false" decoding="sync" />`;
    }
    if (layer.type === 'text') {
        const color = style.color ?? '#ffffff';
        const fontSize = roleFontSize(layer);
        const weight = Math.max(style.fontWeight ?? (layer.role === 'headline' ? 800 : 500), layer.role === 'body' || layer.role === 'caption' ? 700 : 0);
        // Alignment follows the scene's direction, not its language: any right-to-left locale
        // (Arabic today, Hebrew or Persian tomorrow) lays a text run out from the right edge inwards
        // through this one rule, and no position has to be mirrored by hand.
        const align = direction === 'rtl' ? 'right' : 'left';
        const text = String(layer.text ?? '');
        const run = layer.words && layer.words.length > 0 ? layer.words : null;
        // A single-word layer (a kinetic headline token) must never wrap: when the
        // composer's width estimate comes up short, wrapping would break the word
        // and strand an orphan letter (e.g. a lone "ي") on the next line.
        const wrap = run ? '' : /\s/u.test(text.trim()) ? '' : 'white-space:nowrap;';
        // The plan's font sizes are written for a headline that fits two lines. A longer hook shrinks
        // instead of growing out of its box, and a title never exceeds the frame.
        const titleFit = run
            ? 1
            : layer.role === 'headline'
            ? (text.length > 44 ? Math.max(0.58, 44 / text.length) : 1)
            : (text.length > 150 ? 0.7 : text.length > 100 ? 0.85 : 1);
        const sized = Math.round(Math.min(fontSize * titleFit, layer.role === 'headline' ? 78 : fontSize));
        // A word run stays one inline flow: the browser places the words, so no two of them can
        // overlap however wrong an advance-width estimate is, and an RTL run reads right to left
        // from the right edge because the box is right-aligned. Each word is a span the seek loop
        // fades in at its own time.
        // The words sit inside one wrapper, because .ad-text is a flex container: as direct flex
        // items the spaces between them would be dropped and every word would touch the next.
        const inner = run
            ? `<span class="ad-run">${run
                  .map(
                      (word) =>
                          `<span class="ad-word" data-at="${word.at}"${word.color ? ` style="color:${escapeHtml(word.color)}"` : ''}>${escapeHtml(word.text)}</span>`
                  )
                  .join(' ')}</span>`
            : escapeHtml(text);
        return `<div class="ad-text" data-layer="${escapeHtml(String(layer.id))}" style="color:${color};font-size:calc(var(--stage-h) * ${sized} / 1080);font-weight:${weight};text-align:${align};${wrap}">${inner}</div>`;
    }
    if (layer.type === 'shape' || layer.type === 'background') {
        const background = style.background ?? '#5D61EF';
        return `<div class="ad-shape" style="background:${background};border-radius:${shapeRadius(layer)};"></div>`;
    }
    if (layer.type === 'line') {
        const background = style.background ?? style.color ?? '#ffffff';
        return `<div class="ad-line" style="background:${background};"></div>`;
    }
    if (layer.type === 'icon' && layer.icon) {
        const color = style.color ?? '#ffffff';
        const paths = MOTION_ICON_PATHS[layer.icon]
            .map((d) => `<path data-draw="1" d="${d}" pathLength="1" stroke-dasharray="1" stroke-dashoffset="0"></path>`)
            .join('');
        return `<svg class="ad-icon" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
    }
    return '';
};

/**
 * A decorative shape is an accent, never a slab. A plan that asks for half the frame gets a chip instead: without
 * this a single shape layer paints an opaque rectangle over the photograph and the video reads as broken.
 */
const SHAPE_MAX_EXTENT_PCT = 24;
const SHAPE_MAX_OPACITY = 0.3;
/**
 * The band the captions occupy, measured from the top of the frame. Text layers are kept out of it, because a long
 * hook grows out of its own box and lands on the caption line otherwise.
 */
const CAPTION_BAND_TOP_PCT = 70;
let captionBandActive = false;

const layerHtml = (layer: MotionLayer, direction: MotionScene['direction']): string => {
    const style = layer.style ?? {};
    const isShape = layer.type === 'shape';
    const opacity = isShape
        ? Math.min(clamp(style.opacity ?? 1, 0, 1), SHAPE_MAX_OPACITY)
        : clamp(style.opacity ?? 1, 0, 1);
    const width = isShape ? Math.min(layer.position.width, SHAPE_MAX_EXTENT_PCT) : layer.position.width;
    const wantedHeight = isShape ? Math.min(layer.position.height, SHAPE_MAX_EXTENT_PCT) : layer.position.height;
    const height = layer.type === 'text' && captionBandActive
        ? Math.min(wantedHeight, Math.max(6, CAPTION_BAND_TOP_PCT - layer.position.y))
        : wantedHeight;
    const titleTop = layer.type === 'text' && captionBandActive
        ? clamp(layer.position.y, 4, Math.max(4, CAPTION_BAND_TOP_PCT - height - 4))
        : undefined;
    const overflow = 'hidden';
    const radius = layer.type === 'image' ? '18px' : isShape ? '14px' : '0';
    // A box that starts at x with width w must end inside the frame. A model-written layer at x 50 / width 80 would
    // run past the edge and clip its text, so the box is moved back inside.
    // x and y are the centre of the box, not its corner: a 90%-wide box at x 50 is inset 5% on both
    // sides. Read as a corner it sat flush against the frame edge and the Arabic title touched it.
    const centred = layer.type !== 'image' && layer.type !== 'background';
    const rawLeft = centred ? layer.position.x - width / 2 : layer.position.x;
    const rawTop = centred ? layer.position.y - height / 2 : layer.position.y;
    const left = clamp(rawLeft, 0, Math.max(0, 100 - width));
    const top = titleTop ?? clamp(rawTop, 0, Math.max(0, 100 - height));
    // Physical `left`, not `inset-inline-start`: an Arabic scene is dir="rtl", where the logical
    // property resolves to `right` and mirrors the box across the frame, which is how a centred
    // accent ended up over the lower-left of the photo.
    return [
        `<div class="ad-layer" data-layer="${escapeHtml(layer.id)}"`,
        ` style="left:${left}%;top:${top}%;`,
        `width:${width}%;height:${height}%;`,
        `z-index:${layer.z};opacity:${opacity};overflow:${overflow};border-radius:${radius};">`,
        layerContent(layer, direction),
        '</div>',
    ].join('');
};

const sceneHtml = (scene: MotionScene): string =>
    [
        `<section class="ad-scene" data-scene="${escapeHtml(scene.sceneId)}" dir="${scene.direction}"`,
        ` style="display:none;" aria-label="${escapeHtml(scene.intent)}">`,
        ...scene.layers
            .slice()
            .sort((a, b) => a.z - b.z)
            .map((layer) => layerHtml(layer, scene.direction)),
        // The stock photo's credit, drawn on the frame. It sits in the corner the
        // brand watermark does not use, and only when the planner put a line on
        // the scene, so a project's own photos stay clean.
        ...(scene.imageCredit
            ? [`<div class="ad-credit" aria-hidden="true">${escapeHtml(scene.imageCredit)}</div>`]
            : []),
        '</section>',
    ].join('');

interface SerializedLayer {
    id: string;
    /** Text the viewer reads: it takes the narration's beat. */
    beat: boolean;
    /** Words of a text run, each revealed at its own time in the scene; null for plain text. */
    words: { text: string; at: number; color?: string }[] | null;
    z: number;
    delay: number;
    entrance: MotionLayer['entrance'];
    exit: MotionLayer['exit'];
    emphasis: MotionLayer['emphasis'];
    tx: number;
    ty: number;
    scale: number;
    rotation: number;
    opacity: number;
    keyframes: MotionLayer['keyframes'];
}

interface SerializedScene {
    id: string;
    /** Position in the composition: the camera alternates direction with it. */
    index: number;
    start: number;
    duration: number;
    transitionIn: MotionScene['transitionIn'];
    transitionOut: MotionScene['transitionOut'];
    layers: SerializedLayer[];
}

/** How long the film's first scene may spend fading in from black. */
export const FIRST_SCENE_FADE_SEC = 0.3;

const serializeScenes = (motion: MotionProject, offsetSec = 0): SerializedScene[] => {
    let cursor = offsetSec;
    return motion.scenes.map((scene, index) => {
        const nominalStart = cursor;
        // A fade/dissolve-in overlaps the previous scene's tail, so the pair crossfades
        // instead of dipping to the black stage between scenes. The scene keeps its nominal
        // length: it starts the overlap earlier and lasts that much longer.
        const fadeInSec =
            index > 0 && (scene.transitionIn.type === 'fade' || scene.transitionIn.type === 'dissolve')
                ? clamp(safeNumber(scene.transitionIn.durationSec), 0, Math.min(1, scene.durationSec / 2))
                : 0;
        // The film's first scene carries the film's own entrance, and the plan gives it a long fade.
        // At two seconds the first frame is a black rectangle, which is what a viewer sees while he
        // decides whether the film is worth his time, so the entrance is capped: the picture is up
        // within a few tenths of a second and the scene is read from its first moment, not its middle.
        const transitionIn =
            index === 0 && (scene.transitionIn.type === 'fade' || scene.transitionIn.type === 'dissolve')
                ? {
                      ...scene.transitionIn,
                      durationSec: Math.min(
                          clamp(safeNumber(scene.transitionIn.durationSec), 0, 30),
                          FIRST_SCENE_FADE_SEC
                      ),
                  }
                : scene.transitionIn;
        const serialized: SerializedScene = {
            id: scene.sceneId,
            index,
            start: Number((nominalStart - fadeInSec).toFixed(4)),
            duration: Number((scene.durationSec + fadeInSec).toFixed(4)),
            transitionIn,
            transitionOut: scene.transitionOut,
            layers: scene.layers.map((layer) => ({
                id: layer.id,
                beat: layer.type === 'text' && (layer.role === 'headline' || layer.role === 'body' || layer.role === 'label'),
                words: layer.words && layer.words.length > 0 ? layer.words : null,
                z: safeNumber(layer.z),
                delay: clamp(safeNumber(layer.delaySec ?? 0), 0, 30),
                entrance: layer.entrance,
                exit: layer.exit,
                emphasis: layer.emphasis,
                tx: safeNumber(layer.transform.x),
                ty: safeNumber(layer.transform.y),
                scale: safeNumber(layer.transform.scale, 1),
                rotation: safeNumber(layer.transform.rotation),
                // style.opacity is the layer's static opacity (scrims, tints); the seek loop
                // rewrites node opacity each frame, so it has to be folded in here or it is lost.
                opacity: safeNumber(layer.transform.opacity, 1) * clamp(safeNumber(layer.style?.opacity ?? 1, 1), 0, 1),
                keyframes: layer.keyframes.map((keyframe) => ({
                    t: clamp(safeNumber(keyframe.t), 0, 1),
                    property: keyframe.property,
                    value: safeNumber(keyframe.value),
                    easing: keyframe.easing,
                })),
            })),
        };
        cursor = nominalStart + scene.durationSec;
        return serialized;
    });
};

/**
 * The evaluator, embedded as a string so the document is self-contained.
 * It is deliberately plain ES5-compatible JavaScript: no bundler, no imports,
 * no runtime dependency inside the worker page.
 */
/**
 * Motion that runs for the length of a scene. Percentages are of the layer's own
 * box (the transform unit the seek loop already uses); the push is a scale factor.
 * Deliberately small: the point is that the frame never freezes, not that it drifts
 * so far the layout moves.
 */
const CAMERA_PUSH = 0.05;
const CAMERA_DRIFT = 1.1;
const LAYER_DRIFT = 1.4;
const WORD_BEAT_SCALE = 0.014;
const WORD_BEAT_SECONDS = 0.6;
/** How long one word of a text run takes to fade in once its time comes. */
const WORD_REVEAL_SECONDS = 0.28;

const PLAYER_SCRIPT = String.raw`
(function () {
  var scenes = window.__AD_SCENES__ || [];
  var duration = window.__AD_DURATION__ || 0;
  var autoplay = window.__AD_AUTOPLAY__ !== false;
  var startTime = null;
  var rafId = null;

  function clamp(v, min, max) { return Math.min(max, Math.max(min, v)); }

  function ease(name, p) {
    if (name === 'ease-in') return p * p;
    if (name === 'ease-out') return 1 - (1 - p) * (1 - p);
    if (name === 'ease-in-out') return p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
    return p;
  }

  function keyframeValue(layer, property, p, fallback) {
    var frames = [];
    for (var i = 0; i < layer.keyframes.length; i += 1) {
      if (layer.keyframes[i].property === property) frames.push(layer.keyframes[i]);
    }
    if (!frames.length) return fallback;
    frames.sort(function (a, b) { return a.t - b.t; });
    if (p <= frames[0].t) return frames[0].value;
    if (p >= frames[frames.length - 1].t) return frames[frames.length - 1].value;
    for (var j = 0; j < frames.length - 1; j += 1) {
      var a = frames[j];
      var b = frames[j + 1];
      if (p >= a.t && p <= b.t) {
        var span = b.t - a.t;
        var local = span <= 0 ? 1 : (p - a.t) / span;
        return a.value + (b.value - a.value) * ease(b.easing, local);
      }
    }
    return fallback;
  }

  function applyScene(scene, t) {
    var node = document.querySelector('[data-scene="' + scene.id + '"]');
    if (!node) return;
    // The channel's mark belongs to the scene, not to the crossfade: it is shown while its scene is on
    // and hidden otherwise, so it never fades in and out with the picture underneath it.
    var mark = document.querySelector('[data-mark="' + scene.id + '"]');
    var chip = document.querySelector('[data-chip="' + scene.id + '"]');
    var local = t - scene.start;
    var active = local >= -0.0001 && local < scene.duration + 0.0001;
    if (!active) {
      node.style.display = 'none';
      if (mark) mark.style.display = 'none';
      if (chip) chip.style.display = 'none';
      return;
    }
    node.style.display = 'block';
    if (mark) mark.style.display = 'block';
    if (chip) chip.style.display = 'block';

    var opacity = 1;
    var translate = 0;
    var scale = 1;
    var clip = '';

    var inDuration = scene.transitionIn.type === 'cut' ? 0 : Math.max(0.001, scene.transitionIn.durationSec);
    if (inDuration > 0 && local < inDuration) {
      var inProgress = clamp(local / inDuration, 0, 1);
      if (scene.transitionIn.type === 'fade' || scene.transitionIn.type === 'dissolve') opacity = inProgress;
      if (scene.transitionIn.type === 'slide') translate = (1 - inProgress) * 8;
      if (scene.transitionIn.type === 'zoom') scale = 0.94 + 0.06 * inProgress;
      if (scene.transitionIn.type === 'push') translate = (1 - inProgress) * 100;
      if (scene.transitionIn.type === 'wipe') clip = 'inset(0 ' + ((1 - inProgress) * 100) + '% 0 0)';
    }

    var outDuration = scene.transitionOut.type === 'cut' ? 0 : Math.max(0.001, scene.transitionOut.durationSec);
    var remaining = scene.duration - local;
    if (outDuration > 0 && remaining < outDuration) {
      var outProgress = clamp(remaining / outDuration, 0, 1);
      if (scene.transitionOut.type === 'fade' || scene.transitionOut.type === 'dissolve') opacity *= outProgress;
      if (scene.transitionOut.type === 'slide') translate -= (1 - outProgress) * 8;
      if (scene.transitionOut.type === 'zoom') scale *= 0.94 + 0.06 * outProgress;
      if (scene.transitionOut.type === 'push') translate -= (1 - outProgress) * 100;
      if (scene.transitionOut.type === 'wipe') clip = 'inset(0 0 0 ' + ((1 - outProgress) * 100) + '%)';
    }

    // The camera keeps moving for as long as the scene lasts. The entrance and the
    // emphasis are the only motion the frame used to get, so everything stood still
    // from the moment the entrance finished until the cut. A slow push with a drift
    // that alternates per scene means the picture is still moving at every frame of
    // the scene, and the cut lands on a frame that is not identical to the last one.
    var sceneProgress = clamp(local / Math.max(0.001, scene.duration), 0, 1);
    var cameraDir = (scene.index || 0) % 2 === 0 ? 1 : -1;
    scale *= 1 + ${CAMERA_PUSH} * sceneProgress;
    translate += cameraDir * ${CAMERA_DRIFT} * sceneProgress;

    node.style.clipPath = clip;
    node.style.opacity = String(clamp(opacity, 0, 1));
    node.style.transform = 'translate3d(' + translate + '%, 0, 0) scale(' + scale + ')';

    for (var i = 0; i < scene.layers.length; i += 1) {
      applyLayer(scene.id, scene.layers[i], local, scene.duration, t);
    }
  }

  /**
   * How strongly the narration is "hitting" right now: 1 on the first frame of a
   * spoken caption chunk, decaying to 0 over ${WORD_BEAT_SECONDS}. Caption chunks are
   * the voice's own boundaries, so this follows the script and the recording rather
   * than a fixed entrance time.
   */
  function wordBeat(time) {
    var list = window.__AD_CAPTIONS__ || [];
    var last = -1;
    for (var i = 0; i < list.length; i += 1) {
      if (list[i].startSec <= time) last = list[i].startSec;
      else break;
    }
    if (last < 0) return 0;
    var since = time - last;
    if (since > ${WORD_BEAT_SECONDS}) return 0;
    return Math.exp(-since * 7);
  }

  function applyLayer(sceneId, layer, local, sceneDuration, time) {
    var node = document.querySelector('[data-scene="' + sceneId + '"] [data-layer="' + layer.id + '"]');
    if (!node) return;
    var p = clamp(local / sceneDuration, 0, 1);
    var lt = local - (layer.delay || 0);
    if (lt < 0) { node.style.opacity = '0'; return; }
    var inDuration = Math.min(0.6, sceneDuration * 0.25);
    var outDuration = Math.min(0.6, sceneDuration * 0.25);
    var opacity = layer.opacity;
    var tx = layer.tx;
    var ty = layer.ty;
    var scale = layer.scale;
    var rotation = layer.rotation;
    var blur = 0;

    if (inDuration > 0 && lt < inDuration) {
      var enter = ease('ease-out', clamp(lt / inDuration, 0, 1));
      if (layer.entrance === 'fade') opacity *= enter;
      if (layer.entrance === 'rise') { ty += (1 - enter) * 6; opacity *= enter; }
      if (layer.entrance === 'slide-start') { tx -= (1 - enter) * 10; opacity *= enter; }
      if (layer.entrance === 'slide-end') { tx += (1 - enter) * 10; opacity *= enter; }
      if (layer.entrance === 'slide-up') { ty += (1 - enter) * 12; opacity *= enter; }
      if (layer.entrance === 'slide-down') { ty -= (1 - enter) * 12; opacity *= enter; }
      if (layer.entrance === 'pop') { scale *= 0.6 + 0.4 * enter + 0.08 * Math.sin(enter * Math.PI); opacity *= Math.min(1, enter * 2); }
      if (layer.entrance === 'scale') { scale *= 0.9 + 0.1 * enter; opacity *= enter; }
      if (layer.entrance === 'blur') { blur = (1 - enter) * 12; opacity *= enter; }
    }

    var remaining = sceneDuration - local;
    if (outDuration > 0 && remaining < outDuration) {
      var exit = ease('ease-in', clamp(remaining / outDuration, 0, 1));
      if (layer.exit === 'fade') opacity *= exit;
      if (layer.exit === 'sink') { ty -= (1 - exit) * 5; opacity *= exit; }
      if (layer.exit === 'slide-start') { tx += (1 - exit) * 8; opacity *= exit; }
      if (layer.exit === 'slide-end') { tx -= (1 - exit) * 8; opacity *= exit; }
      if (layer.exit === 'slide-up') { ty -= (1 - exit) * 12; opacity *= exit; }
      if (layer.exit === 'slide-down') { ty += (1 - exit) * 12; opacity *= exit; }
      if (layer.exit === 'scale') { scale *= 0.9 + 0.1 * exit; opacity *= exit; }
      if (layer.exit === 'blur') { blur = (1 - exit) * 10; opacity *= exit; }
    }

    // Motion that belongs to the scene, not to the entrance: every layer drifts a
    // little for the whole scene, deeper layers moving more, so the frame has
    // parallax instead of one flat push.
    var depth = clamp((layer.z || 0) / 8, -1, 1);
    tx += depth * ${LAYER_DRIFT} * p;
    ty += Math.sin(p * Math.PI * 2) * 0.6 * (1 - Math.abs(depth));

    // The line the voice is speaking lifts on each of its words: text moves with the
    // narration for as long as the narration runs, not only when it arrives.
    if (layer.beat) scale *= 1 + ${WORD_BEAT_SCALE} * wordBeat(time);

    if (layer.emphasis === 'pulse') scale *= 1 + 0.025 * Math.sin(p * Math.PI * 4);
    if (layer.emphasis === 'float') ty += 1.4 * Math.sin(p * Math.PI * 2);
    if (layer.emphasis === 'ken-burns') scale *= 1 + 0.08 * p;

    tx = keyframeValue(layer, 'x', p, tx);
    ty = keyframeValue(layer, 'y', p, ty);
    scale = keyframeValue(layer, 'scale', p, scale);
    rotation = keyframeValue(layer, 'rotation', p, rotation);
    opacity = keyframeValue(layer, 'opacity', p, opacity);

    var drawPaths = node.querySelectorAll('.ad-icon [data-draw]');
    if (drawPaths.length) {
      var drawn = ease('ease-out', clamp(local / Math.max(0.2, Math.min(0.9, sceneDuration * 0.4)), 0, 1));
      for (var d = 0; d < drawPaths.length; d += 1) {
        drawPaths[d].style.strokeDashoffset = String(1 - drawn);
        drawPaths[d].style.opacity = drawn > 0.001 ? '1' : '0';
      }
    }

    node.style.opacity = String(clamp(opacity, 0, 1));
    node.style.transform = 'translate3d(' + tx + '%, ' + ty + '%, 0) scale(' + scale + ') rotate(' + rotation + 'deg)';
    node.style.filter = blur > 0.01 ? 'blur(' + blur.toFixed(2) + 'px)' : 'none';

    // A word run: every word appears on the beat of the word being spoken. The words are placed by
    // the browser in one flow, so this can only change when a word shows, never where it sits.
    if (layer.words && layer.words.length) {
      var wordNodes = node.querySelectorAll('.ad-word');
      for (var w = 0; w < wordNodes.length; w += 1) {
        var wordAt = Number(wordNodes[w].getAttribute('data-at')) || 0;
        var shown = clamp((local - wordAt) / ${WORD_REVEAL_SECONDS}, 0, 1);
        wordNodes[w].style.opacity = String(shown);
        wordNodes[w].style.transform = 'translate3d(0, ' + ((1 - shown) * 0.3).toFixed(3) + 'em, 0)';
      }
    }
  }

  var captionNode = document.getElementById('ad-captions');
  var captionLine = document.getElementById('ad-caption-line');
  var captionList = window.__AD_CAPTIONS__ || [];
  var captionShown = -2;
  function applyCaption(time) {
    if (!captionNode || !captionLine) return;
    var idx = -1;
    for (var c = 0; c < captionList.length; c += 1) {
      if (time >= captionList[c].startSec && time < captionList[c].endSec) { idx = c; break; }
    }
    if (idx < 0) {
      if (captionShown !== -1) { captionLine.textContent = ''; captionNode.style.opacity = '0'; captionShown = -1; }
      return;
    }
    var cap = captionList[idx];
    var p = Math.min(1, Math.max(0, (time - cap.startSec) / Math.max(cap.endSec - cap.startSec, 0.001)));
    // The line is one shaped run of text: wrapping a single word in a span breaks the cursive joining on both
    // edges, which is what made a word look cut in half. Sync is shown by the underline instead.
    if (captionShown !== idx) {
      captionLine.textContent = cap.text;
      captionNode.style.opacity = '1';
      captionShown = idx;
    }
  }

  var introSec = window.__AD_INTRO__ || 0;
  var bgGlow = document.getElementById('ad-bg-glow');
  var bgGrid = document.getElementById('ad-bg-grid');
  var introNode = document.getElementById('ad-intro');
  var introRule = document.getElementById('ad-intro-rule');
  var introBrand = document.getElementById('ad-intro-brand');
  var introTitle = document.getElementById('ad-intro-title');
  var introBar = document.getElementById('ad-intro-bar');
  var progressNode = document.getElementById('ad-progress');

  function applyIdentity(time) {
    if (bgGlow) {
      bgGlow.style.transform = 'translate3d(' + (Math.sin(time * 0.35) * 6) + '%, ' + (Math.cos(time * 0.27) * 5) + '%, 0)';
    }
    if (bgGrid) bgGrid.style.transform = 'translate3d(0, ' + (-((time * 14) % 80)) + 'px, 0)';
    if (progressNode) {
      var pr = introSec > 0 ? clamp((time - introSec) / Math.max(duration - introSec, 0.001), 0, 1) : clamp(time / Math.max(duration, 0.001), 0, 1);
      progressNode.style.transform = 'scaleX(' + pr + ')';
    }
    if (!introNode) return;
    if (time >= introSec) { introNode.style.display = 'none'; return; }
    introNode.style.display = 'block';
    var fadeOut = time > introSec - 0.32 ? clamp((time - (introSec - 0.32)) / 0.32, 0, 1) : 0;
    introNode.style.opacity = String(clamp(1 - fadeOut, 0, 1));
    var a = ease('ease-out', clamp((time - 0.15) / 0.7, 0, 1));
    introRule.style.transform = 'scaleX(' + a + ')';
    var e1 = ease('ease-out', clamp((time - 0.35) / 0.5, 0, 1));
    introBrand.style.opacity = String(e1);
    introBrand.style.transform = 'translate3d(0,' + ((1 - e1) * 18) + 'px,0)';
    var e2 = ease('ease-out', clamp((time - 0.6) / 0.6, 0, 1));
    introTitle.style.opacity = String(e2);
    introTitle.style.transform = 'translate3d(0,' + ((1 - e2) * 30) + 'px,0)';
    var e3 = ease('ease-out', clamp((time - 1.05) / 0.5, 0, 1));
    introBar.style.transform = 'scaleX(' + e3 + ')';
  }

  function seek(t) {
    var time = clamp(Number(t) || 0, 0, Math.max(0, duration - 0.0001));
    for (var i = 0; i < scenes.length; i += 1) {
      applyScene(scenes[i], time);
    }
    applyIdentity(time);
    applyCaption(time);
    window.__AD_CURRENT_TIME__ = time;
  }

  // Text boxes are sized for the composition, not for a face. A face with wider advances wraps the
  // same words into more lines and spills past the box, which is what happened when the real Arabic
  // face replaced the substitute. Only a layer that overflows is shrunk, in small steps and never
  // past the readable floor, so a box that already fits is untouched.
  function fitText() {
    // Inactive scenes are hidden, and a hidden box has no height to measure against. They are shown
    // for the measurement and put back exactly as they were: this runs before the first frame.
    var sceneNodes = document.querySelectorAll('.ad-scene');
    var hidden = [];
    for (var s = 0; s < sceneNodes.length; s += 1) {
      hidden.push(sceneNodes[s].style.display);
      sceneNodes[s].style.display = 'block';
    }
    var boxes = document.querySelectorAll('.ad-text');
    for (var i = 0; i < boxes.length; i += 1) {
      var box = boxes[i];
      if (!box.clientHeight) continue;
      var size = parseFloat(window.getComputedStyle(box).fontSize);
      if (!isFinite(size) || size <= 0) continue;
      // The fit runs more than once, so the size the composition asked for is remembered on the
      // element: measured against the current size instead, every pass would lower the floor and a
      // layer could shrink without limit.
      if (!box.getAttribute('data-fit-base')) box.setAttribute('data-fit-base', String(size));
      var requested = parseFloat(box.getAttribute('data-fit-base')) || size;
      // Never below 92% of the size the composition asked for: readability is the standing complaint
      // about this style, and the engine must not be the thing that quietly makes text smaller.
      var floor = requested * 0.92;
      var steps = 0;
      // One percent at a time: a coarser step overshoots, because a small change can drop a whole line.
      while (box.scrollHeight - box.clientHeight > 4 && size > floor && steps < 12) {
        size = size * 0.99;
        box.style.fontSize = size + 'px';
        steps += 1;
      }
      // The loop multiplies before it re-tests, so clamp once so the floor is a guarantee, not an
      // approximation.
      if (size < floor) {
        size = floor;
        box.style.fontSize = size + 'px';
      }
      var shrunk = 1 - size / requested;
      // A layer that needed more than a rounding adjustment is a composition that overflows its own
      // box, and that should be fixed where it is authored rather than compensated for on every
      // render. The renderer reports it instead of hiding it.
      if (shrunk > 0.02) {
        window.__FIT_WARNINGS__ = window.__FIT_WARNINGS__ || [];
        window.__FIT_WARNINGS__.push({
          layer: box.getAttribute('data-layer') || '(unnamed)',
          fromPx: Math.round(requested * 100) / 100,
          toPx: Math.round(size * 100) / 100,
          percent: Math.round(shrunk * 1000) / 10,
          text: (box.textContent || '').slice(0, 40),
        });
      }
    }
    for (var r = 0; r < sceneNodes.length; r += 1) {
      sceneNodes[r].style.display = hidden[r];
    }
  }

  // The fit has to be measured against the face that actually draws. document.fonts.ready is not
  // enough: it resolves before the swap has been laid out, so a single pass measures the substitute
  // and shrinks nothing while the real face later wraps into an extra line. The fit therefore
  // repeats until the font set reports loaded and has been measured at least twice, bounded so a
  // document that never settles still renders.
  var fitPasses = 0;
  var settle = function () {
    fitText();
    fitPasses += 1;
    var fontsDone = !document.fonts || document.fonts.status === 'loaded';
    if ((!fontsDone || fitPasses < 3) && fitPasses < 60) {
      requestAnimationFrame(settle);
      return;
    }
    window.__ready = true;
    seek(0);
  };
  window.__seek = seek;
  window.__duration = duration;
  settle();

  if (autoplay && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    var loop = function (now) {
      if (startTime === null) startTime = now;
      var elapsed = (now - startTime) / 1000;
      seek(elapsed % Math.max(duration, 0.001));
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);
  }

  window.__pause = function () {
    if (rafId !== null) cancelAnimationFrame(rafId);
    rafId = null;
    autoplay = false;
  };
})();
`;

const identityBackgroundHtml = (): string =>
    '<div id="ad-bg" class="ad-bg" aria-hidden="true"><div id="ad-bg-glow" class="ad-bg-glow"></div><div id="ad-bg-grid" class="ad-bg-grid"></div></div>';

const identityOverlayHtml = (identity: Identity, title: string, opening: OpeningStyle = 'card'): string =>
    [
        `<div id="ad-intro" class="ad-intro ad-intro--${opening}" aria-hidden="true">`,
        '<div id="ad-intro-rule" class="ad-intro-rule"></div>',
        `<div id="ad-intro-brand" class="ad-intro-brand">${escapeHtml(identity.brand)}</div>`,
        `<div id="ad-intro-title" class="ad-intro-title">${escapeHtml(title)}</div>`,
        '<div id="ad-intro-bar" class="ad-intro-bar"></div>',
        '</div>',
    ].join('');

/**
 * The thin rule that fills left to right with the video.
 *
 * With a caption strip it is emitted inside the frame, after the strip, so it sits at the foot of the
 * strip under the words rather than on the photograph's own bottom edge.
 */
const progressHtml =
    '<div class="ad-progress-track" aria-hidden="true"><div id="ad-progress" class="ad-progress"></div></div>';

const identityCss = (identity: Identity, opening: OpeningStyle = 'card', banded = false): string => {
    const p = identity.palette;
    return `
  #ad-stage { background: ${p.background}; }
  .ad-bg { position: absolute; inset: 0; overflow: hidden; background: ${p.background}; }
  .ad-bg-glow { position: absolute; inset: -20%; background: radial-gradient(circle at 50% 52%, ${p.accent}22 0%, ${p.accent}00 55%); }
  .ad-bg-grid { position: absolute; inset: -80px 0; background-image: linear-gradient(${p.lineSoft} 1px, transparent 1px); background-size: 100% 80px; opacity: 0.55; }
  .ad-intro { position: absolute; inset: 0; z-index: 900; display: none; background: ${p.background}; }
  .ad-intro-rule { position: absolute; left: 0; right: 0; top: 47%; height: 6px; background: ${p.accent}; transform-origin: left center; transform: scaleX(0); }
  .ad-intro-brand { position: absolute; left: 8%; right: 8%; top: 41%; text-align: center; font-weight: 700; font-size: calc(var(--stage-h) * 34 / 1920); color: ${p.muted}; opacity: 0; letter-spacing: 0.04em; }
  .ad-intro-title { position: absolute; left: 8%; right: 8%; top: 50%; text-align: center; font-weight: 800; font-size: calc(var(--stage-h) * 84 / 1920); line-height: 1.2; color: ${p.text}; opacity: 0; }
  .ad-intro-bar { position: absolute; left: 50%; top: 59%; width: 192px; height: 8px; margin-left: -96px; border-radius: 4px; background: ${p.accent}; transform: scaleX(0); }
  ${opening === 'stamp' ? `.ad-intro { background: radial-gradient(circle at 50% 46%, ${p.accent}26 0%, ${p.background} 64%); }
  .ad-intro-rule { top: 52%; }
  .ad-intro-brand { top: 42%; text-align: ${identity.typography.profile === 'arabic' ? 'right' : 'left'}; left: 8%; right: 8%; letter-spacing: 0.22em; }
  .ad-intro-title { top: 55%; text-align: ${identity.typography.profile === 'arabic' ? 'right' : 'left'}; }
  .ad-intro-bar { display: none; }` : ''}
  ${opening === 'slam' ? `.ad-intro { background: radial-gradient(circle at 50% 44%, ${p.accent}33 0%, ${p.background} 66%); }
  .ad-intro-rule { display: none; }
  .ad-intro-title { top: 40%; font-size: calc(var(--stage-h) * 128 / 1920); text-transform: uppercase; letter-spacing: -0.01em; }
  .ad-intro-brand { top: 62%; letter-spacing: 0.3em; }
  .ad-intro-bar { display: none; }` : ''}
  /* The progress rule is quiet in every frame: 3px at 60 percent at the foot of the frame, in the
     strip when there is one and at the bottom edge of the picture when there is not. Across the top
     in the accent colour it was the loudest thing on a photograph of a person, and a frame with the
     captions switched off should not be the uglier of the two. */
  .ad-progress-track { position: absolute; left: 0; right: 0; bottom: 0; top: auto; height: 3px; z-index: 997; background: ${p.line}66; }
  .ad-progress { width: 100%; height: 100%; background: ${p.accent}99; transform-origin: left center; transform: scaleX(0); }
  .ad-captions { font-size: calc(var(--stage-h) * ${identity.layout.captionSize} / ${identity.layout.height}); top: auto; bottom: calc(var(--stage-h) * ${identity.layout.safeBottom} / ${identity.layout.height}); left: 6%; right: 6%; background: none; padding: 0; }
  #ad-caption-line { display: inline-block; padding: 0.26em 0.7em; border-radius: 0.6em; background: linear-gradient(180deg, rgba(10,13,20,0.42) 0%, rgba(10,13,20,0.78) 100%); -webkit-backdrop-filter: blur(7px) saturate(115%); backdrop-filter: blur(7px) saturate(115%); box-shadow: 0 0.15em 0.7em rgba(0,0,0,0.35); }`;
};

export const renderMotionHtml = (motion: MotionProject, options: MotionRenderOptions): string => {
    // Captions own the bottom band: when they are on, scene text is kept out of it. Whether they
    // are on is decided below, once the fallback is resolved, so the flag is set there.
    // A4-M — preview and worker share this seam. The persisted direction is
    // applied to the stored composition at render time without changing its
    // hash, so a queued render cannot silently ignore reviewer direction.
    const palettedMotion = applyCreativeDirectionToMotion(motion);
    // A scene photo must not be hidden by an opaque same-depth backdrop (black video).
    const directed = {
        ...palettedMotion,
        scenes: palettedMotion.scenes.map((scene) => ({ ...scene, layers: keepImageAboveBackdrop(cleanSceneLayers(scene.layers)) })),
    };
    const identity = options.identity;
    const introSec = identity ? clamp(safeNumber(options.introSec ?? 2.4, 2.4), 0.5, 6) : 0;
    // A paragraph of narration is not a composition element. It leaves the scene and becomes a
    // caption, so the frame shows footage with a caption on it instead of a text slide.
    const lifted = liftSentenceLayers(directed, introSec, { keepTitle: options.onVideoText === true });
    const directedScenes = lifted.motion;
    // Word-synced captions from the narration audio win when they exist; the lifted sentences are
    // the fallback for a caller that never asked about captions at all. `captions: false` is the ad
    // turning captions off, and it draws no band - not the fallback, which is how a switched-off
    // caption used to come back on the frame.
    //
    // Resolved before the scenes are serialized, because the band decides where scene text may sit:
    // a band decided afterwards would leave the type drawn on top of it.
    const captionsOff = options.captions === false;
    const given = Array.isArray(options.captions) ? options.captions : [];
    const captionSource = captionsOff ? [] : given.length ? given : lifted.captions;
    captionBandActive = captionSource.length > 0;
    const scenes = serializeScenes(directedScenes, introSec);
    const serialized = JSON.stringify(scenes).replace(/</g, '\\u003c');
    const lang = options.lang ?? directedScenes.contentLanguage;
    const watermark = options.watermark
        ? `<div class="ad-watermark" aria-hidden="true">Avyra</div>`
        : '';
    // The channel's own mark, one per scene, drawn in an overlay that no scene owns: the camera push
    // and drift transform the scene node itself, so a mark inside a scene would be dragged across the
    // picture with the photo. One element per scene means every scene carries the channel, which is
    // what the reference does, and the player shows the mark of the scene it is showing.
    const markText = identity?.mark?.text ?? null;
    const marks = markText
        ? `<div id="ad-marks" aria-hidden="true">${scenes
              .map(
                  (scene) =>
                      `<span class="ad-channel-mark" data-mark="${escapeHtml(scene.id)}">${escapeHtml(markText)}</span>`
              )
              .join('')}</div>`
        : '';

    const shiftedCaptions = captionSource.map((chunk) => ({
        ...chunk,
        startSec: chunk.startSec + introSec,
        endSec: chunk.endSec + introSec,
    }));
    const captions = shiftedCaptions.length
        ? JSON.stringify(shiftedCaptions).replace(/</g, '\\u003c')
        : null;
    const captionLayer = captions
        ? `<div id="ad-captions" class="ad-captions" aria-live="off"><div id="ad-caption-line"></div></div>`
        : '';
    /**
     * The reserved strip under the picture, and the stage height left for the picture.
     *
     * No caption drawn means no band at all: the picture takes the whole frame back, which is the
     * off switch doing what it says rather than leaving a letterbox behind.
     */
    const bandPx = captions
        ? Math.max(0, Math.min(Math.round(options.captionBandPx ?? 0), Math.round(options.height / 2)))
        : 0;
    const stageHeight = options.height - bandPx;
    const ground = identity ? identity.palette.background : '#0b0d14';

    /**
     * The term chips, one per scene, decided by the rule both engines share.
     *
     * The caption text a scene actually shows is the chunks whose window overlaps the scene, not the
     * narration: a chip is refused only when the word is on the picture beside it. With the captions
     * off nothing is on the picture, so the chip is drawn.
     */
    const chips = directedScenes.scenes
        .map((scene, index) => {
            const serialized = scenes[index];
            if (!serialized) return '';
            const caption = shiftedCaptions
                .filter((chunk) => chunk.endSec > serialized.start && chunk.startSec < serialized.start + serialized.duration)
                .map((chunk) => chunk.text)
                .join(' ');
            const text = termChipText(scene.term, caption, !captionsOff);
            if (!text) return '';
            // On the picture, bottom centre. With a caption drawn over the picture rather than in a
            // strip, the chip is lifted clear of the caption's own line instead of sitting in it.
            const lift = captions && bandPx === 0 ? '22%' : '3.2%';
            return `<div class="ad-termchip" data-chip="${escapeHtml(serialized.id)}" aria-hidden="true" style="bottom:${lift}">${escapeHtml(text)}</div>`;
        })
        .join('');

    return `<!doctype html>
<html lang="${escapeHtml(lang)}" dir="${directedScenes.direction}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Advertisement preview</title>
<style>
  ${renderFontFaceCss()}
  :root { --stage-w: ${options.width}px; --stage-h: ${stageHeight}px; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #0b0d14; }
  body { font-family: ${fontStack(motion.contentLanguage)}; }
  #ad-stage { position: relative; width: var(--stage-w); height: var(--stage-h); margin: 0 auto; overflow: hidden; background: #0b0d14; }
  #ad-frame { position: relative; width: var(--stage-w); height: ${options.height}px; margin: 0 auto; background: ${ground}; }
  /* The caption's own ground: the picture stops, the narration carries on below it. */
  #ad-caption-band { width: 100%; height: ${bandPx}px; display: flex; align-items: center; justify-content: center; padding: 0 6%; background: ${ground}; }
  #ad-caption-band .ad-captions { position: static; left: auto; right: auto; bottom: auto; width: 100%; font-size: calc(${bandPx || 1}px * 0.42); text-shadow: none; }
  #ad-caption-band #ad-caption-line { padding: 0; border-radius: 0; background: none; box-shadow: none; -webkit-backdrop-filter: none; backdrop-filter: none; }
  .ad-scene { position: absolute; inset: 0; transform-origin: center; will-change: opacity, transform; }
  .ad-layer { position: absolute; will-change: transform, opacity, filter; }
  .ad-image { width: 100%; height: 100%; object-fit: cover; display: block; border-radius: inherit; }
  .ad-run { display: inline-block; }
  .ad-word { display: inline-block; white-space: nowrap; }
  .ad-text { width: 100%; height: 100%; display: flex; align-items: center; line-height: 1.18; overflow-wrap: anywhere; white-space: pre-wrap; text-shadow: 0 2px 4px rgba(0,0,0,0.98), 0 0 18px rgba(0,0,0,0.9), 0 0 44px rgba(0,0,0,0.75); background: none; }
  /* The scrim behind a title is a blurred glow, not a box: a gradient painted inside the text box has a hard
     edge wherever the box stops, which reads as another broken layer on a flat photograph. A blurred
     pseudo-element fades to nothing on every side and follows the text's own size. */
  .ad-text::before { content: ''; position: absolute; inset: 0; z-index: -1; background: radial-gradient(ellipse 62% 62% at 50% 50%, rgba(4,6,10,0.9) 0%, rgba(4,6,10,0.62) 42%, rgba(4,6,10,0.22) 68%, rgba(4,6,10,0) 86%); }
  .ad-layer.no-scrim .ad-text::before { opacity: 0; }
  .ad-shape, .ad-line { width: 100%; height: 100%; }
  .ad-icon { width: 100%; height: 100%; display: block; overflow: visible; }
  .ad-line { height: 3px; align-self: center; }
  /* Top right, white, small: the channel's own mark rather than our chrome, on every scene. */
  .ad-termchip { position: absolute; left: 50%; transform: translateX(-50%); z-index: 996; max-width: 78%; padding: 0.34em 0.92em; border-radius: 999px; background: rgba(8,10,14,0.82); color: #ffffff; font: 700 calc(var(--stage-h) * 40 / 1080) 'Noto Sans Arabic', 'Inter', sans-serif; line-height: 1.25; text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; box-shadow: 0 2px 10px rgba(0,0,0,0.38); display: none; }
  #ad-marks { position: absolute; inset: 0; z-index: 999; pointer-events: none; }
  .ad-channel-mark { position: absolute; top: 2.6%; right: 2.6%; display: none; font: 700 calc(var(--stage-h) * 26 / 1080) 'Inter', 'Noto Sans Arabic', sans-serif; letter-spacing: 0.01em; color: #ffffff; text-shadow: 0 1px 6px rgba(0,0,0,0.55), 0 0 14px rgba(0,0,0,0.35); }
  .ad-watermark { position: absolute; inset-inline-end: 2.5%; bottom: 2.5%; z-index: 999; font: 600 calc(var(--stage-h) * 20 / 1080) 'Inter', sans-serif; letter-spacing: 0.08em; color: rgba(255,255,255,0.55); text-shadow: 0 1px 4px rgba(0,0,0,0.5); }
  .ad-credit { position: absolute; inset-inline-start: 2.5%; bottom: 2.5%; z-index: 999; max-width: 62%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font: 500 calc(var(--stage-h) * 19 / 1080) 'Inter', sans-serif; letter-spacing: 0.02em; color: rgba(255,255,255,0.85); text-shadow: 0 1px 3px rgba(0,0,0,0.8), 0 0 12px rgba(0,0,0,0.45); }
  .ad-captions { position: absolute; left: 8%; right: 8%; bottom: 8%; z-index: 998; text-align: center; font: 700 calc(var(--stage-h) * 46 / 1080) 'Noto Naskh Arabic', 'Noto Sans Arabic', 'Inter', sans-serif; line-height: 1.35; color: rgba(255,255,255,0.96); text-shadow: 0 2px 6px rgba(0,0,0,0.85), 0 0 18px rgba(0,0,0,0.6); opacity: 0; pointer-events: none; background: none; padding: 0; }
  #ad-caption-line { display: inline-block; padding: 0.26em 0.7em; border-radius: 0.6em; background: linear-gradient(180deg, rgba(10,13,20,0.42) 0%, rgba(10,13,20,0.78) 100%); -webkit-backdrop-filter: blur(7px) saturate(115%); backdrop-filter: blur(7px) saturate(115%); box-shadow: 0 0.15em 0.7em rgba(0,0,0,0.35); }
${identity ? identityCss(identity, options.opening, bandPx > 0) : ''}
  @media (prefers-reduced-motion: reduce) { .ad-scene, .ad-layer { transition: none !important; } }
</style>
</head>
<body>
${bandPx > 0 ? '<div id="ad-frame">' : ''}
<div id="ad-stage" dir="${directedScenes.direction}">
${identity ? identityBackgroundHtml() : ''}
${directedScenes.scenes.map((scene) => sceneHtml(scene)).join('\n')}
${chips}
${marks}
${identity ? identityOverlayHtml(identity, options.introTitle ?? identity.brand, options.opening) : ''}
${identity && bandPx > 0 ? '' : identity ? progressHtml : ''}
${bandPx > 0 ? '' : captionLayer}
${watermark}
</div>
${bandPx > 0 ? `<div id="ad-caption-band">${captionLayer}</div>${identity ? progressHtml : ''}</div>` : ''}
<script>
window.__AD_SCENES__ = ${serialized};
window.__AD_DURATION__ = ${Number((motion.totalDurationSec + introSec).toFixed(4))};
${introSec > 0 ? `window.__AD_INTRO__ = ${introSec};\n` : ''}
${captions ? `window.__AD_CAPTIONS__ = ${captions};\n` : ''}window.__AD_AUTOPLAY__ = ${options.autoplay ? 'true' : 'false'};
window.__AD_NO_SCRIM__ = (function () {
  // A photograph that is already dark or uniform needs no scrim: painting one over it only makes the text
  // sit in a visible pool. Measure the pixels behind each text box once the photo has decoded.
  var DARK_ENOUGH = 0.32;
  function measure() {
    var scenes = document.querySelectorAll('.ad-scene');
    for (var s = 0; s < scenes.length; s += 1) {
      var img = scenes[s].querySelector('img.ad-image');
      if (!img) continue;
      var canvas = document.createElement('canvas');
      canvas.width = 64; canvas.height = 36;
      var ctx = canvas.getContext('2d');
      if (!ctx) continue;
      try { ctx.drawImage(img, 0, 0, 64, 36); } catch (error) { continue; }
      var layers = scenes[s].querySelectorAll('.ad-layer');
      for (var l = 0; l < layers.length; l += 1) {
        if (!layers[l].querySelector('.ad-text')) continue;
        var left = parseFloat(layers[l].style.left || '0') / 100;
        var top = parseFloat(layers[l].style.top || '0') / 100;
        var width = parseFloat(layers[l].style.width || '100') / 100;
        var height = parseFloat(layers[l].style.height || '100') / 100;
        var x = Math.max(0, Math.min(63, Math.round(left * 64)));
        var y = Math.max(0, Math.min(35, Math.round(top * 36)));
        var w = Math.max(1, Math.min(64 - x, Math.round(width * 64)));
        var h = Math.max(1, Math.min(36 - y, Math.round(height * 36)));
        var data;
        try { data = ctx.getImageData(x, y, w, h).data; } catch (error) { continue; }
        var sum = 0;
        var n = 0;
        for (var i = 0; i < data.length; i += 4) { sum += (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255; n += 1; }
        if (n && sum / n < DARK_ENOUGH) layers[l].className += ' no-scrim';
      }
    }
    return true;
  }
  var pending = [];
  var images = document.querySelectorAll('img.ad-image');
  for (var k = 0; k < images.length; k += 1) {
    if (images[k].complete) continue;
    pending.push(new Promise(function (resolve) { images[k].addEventListener('load', resolve); images[k].addEventListener('error', resolve); }));
  }
  return Promise.all(pending).then(measure).catch(function () { return false; });
})();
${PLAYER_SCRIPT}
</script>
</body>
</html>`;
};

/**
 * The preview surface is sandboxed: scripts are allowed (the player needs
 * them) but same-origin, forms, popups and top navigation are not. Combined
 * with the escaped document, this is the XSS boundary.
 */
export const PREVIEW_SANDBOX = 'allow-scripts';

// Layers with delaySec appear that many seconds into the scene (voice-timed).
