import type { MotionLayer } from './motion.schema';
import type { MotionIconName } from './motion-icons';
import { MAX_WORDS_PER_LAYER, MAX_LAYERS_PER_SCENE } from './advertisements.constants';
import type { TemplateStyle } from './motion-templates';

/**
 * Scene composer: turns one scene's narration into a small motion-graphics composition using only the closed motion.v1
 * primitives (shape, line, icon, text, background, entrances, keyframes, delaySec). Pure and deterministic: no I/O, no
 * provider, no markup. What it does that a template does not:
 *  - reads the narration for concepts (EN and Egyptian/MSA Arabic) and draws a motif for them (flow, cycle, stat, chips);
 *  - schedules every element on the time of the narration word that names it (word timings when the audio analysis has
 *    them, otherwise a proportional estimate over the scene);
 *  - types the headline word by word (kinetic typography);
 *  - moves a virtual camera (push-in or pan) with per-layer parallax;
 *  - lays out from the real canvas aspect, so circles stay circles in 16:9 and 9:16 and RTL mirrors on its own.
 * No brand is hard-coded; the topic pill shows the project title and is omitted without one.
 */

const MAX_LAYER_DELAY_SECONDS = 30;

export interface ComposeWord {
    token: string;
    /** Seconds from the start of THIS scene. */
    startSec: number;
}

export interface ComposeInput {
    index: number;
    total: number;
    durationSec: number;
    label: string;
    headline: string;
    narration: string;
    language: 'ar' | 'en';
    /** Canvas width / height. */
    aspect: number;
    style: TemplateStyle;
    topic?: string;
    /** Real word timings for the scene when the audio analysis has them. */
    words?: ComposeWord[];
}

export type MotifKind = 'flow' | 'cycle' | 'stat' | 'chips';

// ---------------------------------------------------------------------------------------------------------------------
// Concepts
// ---------------------------------------------------------------------------------------------------------------------

const KEYWORDS: ReadonlyArray<[RegExp, MotionIconName]> = [
    [/(شمس|شمسي|solar|sunlight|\bsun\b)/iu, 'sun'],
    [/(بطاري|تخزين|battery|storage|stored)/iu, 'battery'],
    [/(محول|inverter|convert|turns|بيحول|تحويل)/iu, 'gear'],
    [/(كهرب|تيار|طاق|electric|current|energy|power|grid)/iu, 'plug'],
    [/(لوح|ألواح|خلاي|panel|cell|silicon|roof|سطح)/iu, 'layers'],
    [/(بيئ|اخضر|نظيف|green|clean|planet|eco)/iu, 'leaf'],
    [/(سحاب|cloud)/iu, 'cloud'],
    [/(هدف|target|goal|aim)/iu, 'target'],
    [/(احصائ|بيانات|نسب|chart|data|stats|report|metric)/iu, 'chart'],
    [/(سرع|فوري|بسرعة|speed|fast|quick|instant)/iu, 'bolt'],
    [/(وقت|دقيق|ساعة|ثانية|time|minute|hour|clock|schedule|ليل|evening|night)/iu, 'clock'],
    [/(أمان|حماي|ثقة|secure|safe|trust|protect|privacy)/iu, 'shield'],
    [/(نمو|زياد|ارباح|أرباح|مبيعات|grow|increase|sales|revenue|boost|rise)/iu, 'trending-up'],
    [/(سعر|فلوس|مال|خصم|عرض|فاتور|توفر|توفير|price|cost|save|saving|bill|deal|offer|discount|free)/iu, 'dollar'],
    [/(رسال|محادث|تواصل|اتصل|message|chat|talk|contact|support)/iu, 'chat'],
    [/(ابحث|دور|بحث|search|find|discover)/iu, 'search'],
    [/(عميل|مستخدم|فريق|ناس|customer|user|team|people|client)/iu, 'user'],
    [/(بيت|منزل|بيوت|home|house|room|smart)/iu, 'home'],
    [/(موقع|مكان|فرع|location|place|store|nearby)/iu, 'location'],
    [/(عالم|دولي|عالمي|global|world|international|online)/iu, 'globe'],
    [/(هدية|جائزة|gift|reward|bonus)/iu, 'gift'],
    [/(شراء|اشتري|سلة|buy|shop|cart|order)/iu, 'cart'],
    [/(صور|كاميرا|photo|camera|video|visual)/iu, 'camera'],
    [/(تنبيه|إشعار|notify|alert|reminder)/iu, 'bell'],
    [/(بريد|ايميل|email|mail|newsletter)/iu, 'mail'],
    [/(ابدأ|احجز|جرب|start|launch|try|book|demo)/iu, 'play'],
    [/(ركب|تركيب|install|setup|set up|assemble|شغل|شغّل)/iu, 'gear'],
    [/(موبايل|جوال|تطبيق|phone|mobile|app\b|connect|اتصل)/iu, 'phone'],
    [/(تابع|راقب|monitor|track|watch|dashboard)/iu, 'chart'],
    [/(تم|جاهز|نجاح|done|ready|success|complete|enjoy)/iu, 'check'],
];
const FILLER_ICONS: MotionIconName[] = ['sparkle', 'star', 'target', 'layers', 'trending-up'];

const DIACRITICS = /[\u064B-\u065F\u0670]/g;
const clean = (token: string): string =>
    token.replace(DIACRITICS, '').replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, '').trim();

interface Concept {
    icon: MotionIconName;
    /** The narration word that names it. */
    word: string;
    /** Seconds into the scene. */
    at: number;
}

const STAT_PATTERN = /(\d[\d.,]*\s*%?|%|half|double|twice|نص|نصف|ضعف|مرتين)/iu;
const CYCLE_PATTERN = /(every|again|loop|cycle|daily|always|دايما|دائما|كل يوم|مستمر|يتكرر)/iu;
const FLOW_PATTERN = /(\bthen\b|into|turns|بعدين|بيحول|تحويل|يتحول|ثم)/iu;

/** Narration words with a start time: the real timings when given, otherwise spread by length across the scene. */
export const timedWords = (narration: string, durationSec: number, words?: ComposeWord[]): ComposeWord[] => {
    if (words && words.length > 0) {
        return words.filter((w) => clean(w.token)).map((w) => ({ token: w.token, startSec: Math.max(0, w.startSec) }));
    }
    const tokens = narration.split(/\s+/u).filter((t) => clean(t));
    if (tokens.length === 0) return [];
    const weights = tokens.map((t) => Math.max(1, Array.from(clean(t)).length) + 1);
    const total = weights.reduce((a, b) => a + b, 0);
    const span = Math.max(0.5, durationSec * 0.85 - 0.2);
    let acc = 0;
    return tokens.map((token, i) => {
        const startSec = 0.2 + (acc / total) * span;
        acc += weights[i];
        return { token, startSec: Number(startSec.toFixed(2)) };
    });
};

export const extractConcepts = (words: ComposeWord[], durationSec: number, max = 3): Concept[] => {
    const found: Concept[] = [];
    const seen = new Set<MotionIconName>();
    for (const w of words) {
        const text = clean(w.token);
        if (!text) continue;
        for (const [pattern, icon] of KEYWORDS) {
            if (pattern.test(text)) {
                if (!seen.has(icon)) {
                    seen.add(icon);
                    found.push({ icon, word: text, at: w.startSec });
                }
                break;
            }
        }
        if (found.length >= max) break;
    }
    // Scenes that name fewer than `max` things still get a full motif: filler concepts take the longest words, spaced out.
    if (found.length < Math.min(max, 2)) {
        const spare = words
            .filter((w) => Array.from(clean(w.token)).length >= 4 && !found.some((f) => f.word === clean(w.token)))
            .sort((a, b) => Array.from(clean(b.token)).length - Array.from(clean(a.token)).length);
        let f = 0;
        for (const w of spare) {
            if (found.length >= Math.min(max, 2)) break;
            const icon = FILLER_ICONS.find((i) => !seen.has(i)) ?? FILLER_ICONS[f++ % FILLER_ICONS.length];
            seen.add(icon);
            found.push({ icon, word: clean(w.token), at: w.startSec });
        }
    }
    found.sort((a, b) => a.at - b.at);
    return found.map((c) => ({ ...c, at: Math.min(c.at, Math.max(0.4, durationSec * 0.8)) }));
};

const ROTATION: MotifKind[] = ['flow', 'cycle', 'chips', 'flow'];

export const chooseMotif = (narration: string, concepts: Concept[], index: number): MotifKind => {
    if (STAT_PATTERN.test(narration) && /\d|%|half|double|twice|نص|نصف|ضعف/u.test(narration)) return 'stat';
    if (CYCLE_PATTERN.test(narration)) return 'cycle';
    if (FLOW_PATTERN.test(narration) && concepts.length >= 2) return 'flow';
    return concepts.length >= 3 ? ROTATION[index % ROTATION.length] : index % 2 === 0 ? 'cycle' : 'chips';
};

// ---------------------------------------------------------------------------------------------------------------------
// Geometry (all positions are percentages of the stage; sizes come from the real aspect so circles stay circles)
// ---------------------------------------------------------------------------------------------------------------------

const r2 = (n: number): number => Number(n.toFixed(2));
const clampN = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

interface Box {
    x: number;
    y: number;
    width: number;
    height: number;
}

const blank = { transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, keyframes: [] as MotionLayer['keyframes'] };

const tint = (fg: string, bg: string, a: number): string => {
    const ch = (h: string, i: number): number => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
    const mix = (i: number): string => Math.round(ch(fg, i) * a + ch(bg, i) * (1 - a)).toString(16).padStart(2, '0');
    return `#${mix(0)}${mix(1)}${mix(2)}`.toUpperCase();
};

const FEEL = {
    calm: { enter: 'fade', pop: 'scale', word: ['fade', 'blur'], ease: 'ease-in-out', transitions: ['dissolve', 'fade', 'dissolve'], drift: 0.035 },
    snappy: { enter: 'scale', pop: 'pop', word: ['slide-up', 'pop', 'slide-start'], ease: 'ease-out', transitions: ['push', 'wipe', 'slide'], drift: 0.05 },
    bouncy: { enter: 'pop', pop: 'pop', word: ['pop', 'slide-down', 'pop'], ease: 'ease-out', transitions: ['zoom', 'wipe', 'push'], drift: 0.06 },
    crisp: { enter: 'rise', pop: 'scale', word: ['fade', 'rise', 'slide-up'], ease: 'ease-out', transitions: ['fade', 'dissolve', 'slide'], drift: 0.04 },
} as const;

export const transitionFor = (style: TemplateStyle, index: number): 'dissolve' | 'fade' | 'push' | 'wipe' | 'slide' | 'zoom' =>
    FEEL[style.feel].transitions[index % 3];

/** Size in stage units: `h` is a height in % of the stage; the width follows so the box is square on screen. */
const square = (cx: number, cy: number, h: number, aspect: number): Box => ({
    x: r2(cx - h / aspect / 2),
    y: r2(cy - h / 2),
    width: r2(h / aspect),
    height: r2(h),
});

/** The engine's default for a rounded box is a fixed 24px corner (true circular ends). A percent radius would stretch
 * into ovals on wide boxes, so only square cards set one. */
const radiusStyle = (shape: 'pill' | 'rounded' | 'square'): { borderRadius?: number } => (shape === 'square' ? { borderRadius: 3 } : {});

/** Approximate advance width of a word in em, by glyph class (bold sans). */
const wordEm = (word: string, arabic: boolean): number => {
    let em = 0;
    for (const ch of Array.from(word)) {
        if (arabic && /[\u0600-\u06FF]/u.test(ch)) em += DIACRITICS_RE.test(ch) ? 0 : 0.5;
        else if (/[iljtfI.,:;!'|]/u.test(ch)) em += 0.3;
        else if (/[mwMW@%]/u.test(ch)) em += 0.88;
        else if (/\p{Lu}/u.test(ch)) em += 0.7;
        else if (/\p{N}/u.test(ch)) em += 0.6;
        else em += 0.57;
    }
    return em;
};
const DIACRITICS_RE = /[\u064B-\u065F\u0670]/u;

class Builder {
    readonly layers: MotionLayer[] = [];
    private zNext = 3;
    constructor(
        readonly input: ComposeInput,
        readonly cap: number
    ) {}

    /** Scene-normalised time (0..1) of a second offset; keyframes run on scene progress, not layer time. */
    norm(seconds: number): number {
        return clampN(seconds / Math.max(0.5, this.input.durationSec), 0, 1);
    }

    get palette() {
        return this.input.style.palette;
    }

    soft(a: number): string {
        return tint(this.palette.accent, this.palette.background, a);
    }

    at(seconds: number): number {
        // The schema and engine cap a layer delay at 30s; long scenes must not exceed it.
        return r2(clampN(seconds, 0, Math.min(this.cap, MAX_LAYER_DELAY_SECONDS)));
    }

    /**
     * Adds a layer whose `position` is written the way this file writes every box: as its top-left
     * corner and its size.
     *
     * The engine reads `position.x`/`y` as the CENTRE of the box for every layer except images and
     * backgrounds, which it places by the corner (`motion-engine.ts`, layerHtml: "x and y are the
     * centre of the box, not its corner"). The conversion therefore lives here, in one place, so a
     * box described by its corner always reaches the engine as the centre it expects.
     *
     * Getting this wrong shifts every box by half its own width: that is what drew the Arabic
     * headline's words on top of each other, since a run of word boxes advanced by corner was pulled
     * back over its neighbour by half a word.
     */
    add(layer: Partial<MotionLayer> & Pick<MotionLayer, 'id' | 'type' | 'position'>, z?: number): MotionLayer {
        const full = {
            ...blank,
            entrance: 'fade',
            exit: 'fade',
            emphasis: 'none',
            z: z ?? this.zNext++,
            ...layer,
        } as MotionLayer;
        full.keyframes = [...(layer.keyframes ?? [])];
        full.transform = { ...(layer.transform ?? blank.transform) };
        // The schema keeps boxes on the canvas: x/y in 0..100, size in 1..100.
        const pos = full.position;
        const width = r2(clampN(pos.width, 1, 100));
        const height = r2(clampN(pos.height, 1, 100));
        // Images and backgrounds are placed by their corner; everything else by its centre.
        const byCorner = full.type === 'image' || full.type === 'background';
        full.position = {
            x: r2(clampN(byCorner ? pos.x : pos.x + width / 2, 0, 100)),
            y: r2(clampN(byCorner ? pos.y : pos.y + height / 2, 0, 100)),
            width,
            height,
        };
        if (this.layers.length < MAX_LAYERS_PER_SCENE) this.layers.push(full);
        return full;
    }
}

/**
 * Camera. Layers drift away from the stage centre (push-in) or all slide one way (pan), scaled per layer for parallax.
 * The move is merged into the layer's own x/y keyframes (orbits, line draws) so connected parts stay connected.
 */
const applyCamera = (layer: MotionLayer, kind: 'push' | 'pan-start' | 'pan-end', amount: number, depth: number): void => {
    // Same convention as the engine: a centre for everything but images and backgrounds, a corner for those.
    const byCorner = layer.type === 'image' || layer.type === 'background';
    const cx = byCorner ? layer.position.x + layer.position.width / 2 : layer.position.x;
    const cy = byCorner ? layer.position.y + layer.position.height / 2 : layer.position.y;
    const total = (axis: 'x' | 'y'): number => {
        if (kind === 'push') return ((axis === 'x' ? cx : cy) - 50) * amount * 1.4 * depth;
        return axis === 'x' ? (kind === 'pan-start' ? -1 : 1) * amount * 100 * depth : 0;
    };
    for (const axis of ['x', 'y'] as const) {
        const size = axis === 'x' ? layer.position.width : layer.position.height;
        const per = (t: number): number => clampN(((total(axis) * t) / Math.max(1, size)) * 100, -300, 300);
        const own = layer.keyframes.filter((k) => k.property === axis).sort((a, b) => a.t - b.t);
        if (own.length === 0) {
            layer.keyframes.push({ t: 0, property: axis, value: 0, easing: 'ease-in-out' }, { t: 1, property: axis, value: r2(per(1)), easing: 'ease-in-out' });
            continue;
        }
        const first = own[0];
        const last = own[own.length - 1];
        if (first.t > 0) layer.keyframes.push({ t: 0, property: axis, value: first.value, easing: 'linear' });
        if (last.t < 1) layer.keyframes.push({ t: 1, property: axis, value: last.value, easing: 'linear' });
        for (const k of layer.keyframes) if (k.property === axis) k.value = r2(clampN(k.value + per(k.t), -360, 360));
    }
    if (kind === 'push' && layer.emphasis === 'none') layer.emphasis = 'ken-burns';
};

// ---------------------------------------------------------------------------------------------------------------------
// Motifs
// ---------------------------------------------------------------------------------------------------------------------

interface Region {
    cx: number;
    cy: number;
    /** Half extents in stage %. */
    hw: number;
    hh: number;
}

const node = (b: Builder, id: string, cx: number, cy: number, h: number, icon: MotionIconName, at: number, accentFill = false): void => {
    const { aspect, style } = b.input;
    const box = square(cx, cy, h, aspect);
    const ring = b.add({
        id: `${id}-ring`,
        type: 'shape',
        shape: 'circle',
        position: box,
        style: { background: accentFill ? b.palette.accent : b.soft(0.2) },
        entrance: FEEL[style.feel].pop,
        emphasis: style.feel === 'calm' ? 'none' : 'pulse',
        delaySec: b.at(at),
    });
    const ih = h * 0.52;
    const ibox = square(cx, cy, ih, aspect);
    const icon$ = b.add({
        id: `${id}-icon`,
        type: 'icon',
        icon,
        position: ibox,
        style: { color: accentFill ? b.palette.background : b.palette.accent },
        entrance: FEEL[style.feel].enter,
        delaySec: b.at(at + 0.12),
    });
    void ring;
    void icon$;
};

const caption = (b: Builder, id: string, text: string, cx: number, y: number, widthPct: number, at: number, size: number): void => {
    b.add({
        id,
        type: 'text',
        role: 'label',
        text: text.slice(0, 40),
        position: { x: r2(cx - widthPct / 2), y: r2(y), width: r2(widthPct), height: r2(size * 0.55 + 2) },
        style: { color: b.palette.muted, fontSize: size, fontWeight: 700 },
        entrance: 'fade',
        delaySec: b.at(at + 0.2),
    });
};

/** A line that draws itself from its start edge: scale up while shifting, so the near end stays fixed. */
const drawLine = (b: Builder, id: string, box: Box, at: number, vertical: boolean, rtl: boolean): void => {
    const start = b.at(at);
    const t0 = b.norm(start);
    const t1 = b.norm(start + 0.7);
    const layer = b.add({
        id,
        type: 'line',
        position: box,
        style: { background: b.palette.accent },
        entrance: 'none',
        delaySec: start,
    });
    const shift = vertical ? -49 : rtl ? 49 : -49;
    const axis = vertical ? 'y' : 'x';
    layer.keyframes = [
        { t: t0, property: 'scale', value: 0.05, easing: 'ease-out' },
        { t: Math.max(t1, t0 + 0.01), property: 'scale', value: 1, easing: 'ease-out' },
        { t: t0, property: axis, value: shift, easing: 'ease-out' },
        { t: Math.max(t1, t0 + 0.01), property: axis, value: 0, easing: 'ease-out' },
    ];
};

const motifFlow = (b: Builder, region: Region, concepts: Concept[], portrait: boolean): void => {
    const { aspect, style } = b.input;
    const items = concepts.slice(0, 3);
    const n = items.length;
    if (n === 0) return;
    const nodeH = portrait ? 13 : 24;
    const spanX = portrait ? 0 : region.hw * 2 - nodeH / aspect;
    const spanY = portrait ? region.hh * 2 - nodeH : 0;
    items.forEach((c, i) => {
        const f = n === 1 ? 0.5 : i / (n - 1);
        const cx = portrait ? region.cx : region.cx - spanX / 2 + f * spanX;
        const cy = portrait ? region.cy - spanY / 2 + f * spanY : region.cy - 3;
        node(b, `n${i}`, cx, cy, nodeH, c.icon, c.at, i === n - 1);
        caption(b, `n${i}-word`, c.word, cx, cy + nodeH / 2 + 1.5, portrait ? 40 : 14, c.at, 26);
        if (i < n - 1) {
            const next = items[i + 1];
            if (portrait) {
                const y0 = cy + nodeH / 2 + 5;
                const y1 = region.cy - spanY / 2 + ((i + 1) / (n - 1)) * spanY - nodeH / 2 - 1;
                drawLine(b, `l${i}`, { x: r2(region.cx - 0.2), y: r2(y0), width: 0.4, height: r2(Math.max(2, y1 - y0)) }, next.at - 0.25, true, false);
            } else {
                const x0 = cx + nodeH / aspect / 2 + 0.6;
                const x1 = region.cx - spanX / 2 + ((i + 1) / (n - 1)) * spanX - nodeH / aspect / 2 - 0.6;
                drawLine(b, `l${i}`, { x: r2(x0), y: r2(region.cy - 3 - 0.4), width: r2(Math.max(2, x1 - x0)), height: 0.8 }, next.at - 0.25, false, b.input.language === 'ar');
            }
        }
    });
    void style;
};

const motifCycle = (b: Builder, region: Region, concepts: Concept[], durationSec: number): void => {
    const { aspect, style } = b.input;
    const h = Math.min(region.hh, region.hw / aspect) * 2;
    const orbitH = h * 0.72;
    node(b, 'core', region.cx, region.cy, h * 0.34, concepts[0]?.icon ?? 'sparkle', 0.15, true);
    b.add({
        id: 'orbit',
        type: 'shape',
        shape: 'circle',
        position: square(region.cx, region.cy, orbitH * 1.0, aspect),
        style: { background: b.soft(0.07) },
        entrance: 'scale',
        emphasis: 'none',
        delaySec: b.at(0.05),
    }, 2);
    const satellites = concepts.slice(1, 4);
    const steps = 8;
    satellites.forEach((c, i) => {
        const startAngle = (i / Math.max(1, satellites.length)) * Math.PI * 2 - Math.PI / 2;
        const sh = h * 0.2;
        const r = orbitH / 2;
        const home = { cx: region.cx + (Math.cos(startAngle) * r) / aspect, cy: region.cy + Math.sin(startAngle) * r };
        const box = square(home.cx, home.cy, sh, aspect);
        const disc = b.add({
            id: `sat${i}-ring`,
            type: 'shape',
            shape: 'circle',
            position: box,
            style: { background: b.soft(0.3) },
            entrance: FEEL[style.feel].pop,
            delaySec: b.at(c.at),
        });
        const ibox = square(home.cx, home.cy, sh * 0.55, aspect);
        const glyph = b.add({
            id: `sat${i}-icon`,
            type: 'icon',
            icon: c.icon,
            position: ibox,
            style: { color: b.palette.accent },
            entrance: 'fade',
            delaySec: b.at(c.at + 0.1),
        });
        // Orbit: one full lap over the scene as x/y keyframes relative to the home position.
        for (const layer of [disc, glyph]) {
            const kfs: MotionLayer['keyframes'] = [];
            for (let s = 0; s <= steps; s += 1) {
                const a = startAngle + (s / steps) * Math.PI * 2;
                const dxStage = ((Math.cos(a) - Math.cos(startAngle)) * r) / aspect;
                const dyStage = (Math.sin(a) - Math.sin(startAngle)) * r;
                const t = s / steps;
                kfs.push({ t, property: 'x', value: r2(clampN((dxStage / layer.position.width) * 100, -360, 360)), easing: 'linear' });
                kfs.push({ t, property: 'y', value: r2(clampN((dyStage / layer.position.height) * 100, -360, 360)), easing: 'linear' });
            }
            layer.keyframes = kfs.slice(0, 18);
        }
        void durationSec;
    });
};

const motifStat = (b: Builder, region: Region, narration: string, concepts: Concept[], durationSec: number): void => {
    const { aspect, style } = b.input;
    const m = narration.match(/\d[\d.,]*\s*%?/u);
    const big = (m ? m[0].replace(/\s+/g, '') : b.input.language === 'ar' ? '٢×' : '2×').slice(0, 8);
    const h = Math.min(region.hh, region.hw / aspect) * 2;
    const base = concepts.find((c) => c.at < durationSec) ?? concepts[0];
    const statSize = Math.round(190 * (h > 40 ? 1 : 0.75));
    const statW = Math.min(region.hw * 2, (Array.from(big).length * 0.66 * statSize) / 1080 * 100 / aspect + 2);
    b.add({
        id: 'stat-disc',
        type: 'shape',
        shape: 'circle',
        position: square(region.cx, region.cy - 2, h * 0.9, aspect),
        style: { background: b.soft(0.2) },
        entrance: 'scale',
        emphasis: style.feel === 'calm' ? 'none' : 'pulse',
        delaySec: b.at(0.1),
    });
    b.add({
        id: 'stat-number',
        type: 'text',
        role: 'headline',
        text: big,
        position: { x: r2(region.cx - statW / 2), y: r2(region.cy - h * 0.2), width: r2(statW), height: r2(h * 0.4) },
        style: { color: b.palette.accent, fontSize: statSize, fontWeight: 800 },
        entrance: 'pop',
        delaySec: b.at(base ? base.at : 0.5),
    });
    const barW = region.hw * 1.6;
    b.add({
        id: 'stat-track',
        type: 'line',
        position: { x: r2(region.cx - barW / 2), y: r2(region.cy + h * 0.32), width: r2(barW), height: 1.2 },
        style: { background: b.soft(0.25) },
        entrance: 'fade',
        delaySec: b.at(0.6),
    });
    const fill = b.add({
        id: 'stat-fill',
        type: 'line',
        position: { x: r2(region.cx - barW / 2), y: r2(region.cy + h * 0.32), width: r2(barW), height: 1.2 },
        style: { background: b.palette.accent },
        entrance: 'none',
        delaySec: b.at(0.7),
    });
    // Fills from its start edge: width grows via scale, the near edge stays put.
    const rtl = b.input.language === 'ar';
    const f0 = b.norm(0.7);
    const f1 = b.norm(2.2);
    fill.keyframes = [
        { t: f0, property: 'scale', value: 0.02, easing: 'ease-out' },
        { t: Math.max(f1, f0 + 0.01), property: 'scale', value: 1, easing: 'ease-out' },
        { t: f0, property: 'x', value: rtl ? 49 : -49, easing: 'ease-out' },
        { t: Math.max(f1, f0 + 0.01), property: 'x', value: 0, easing: 'ease-out' },
    ];
    if (base) node(b, 'stat-icon', region.cx, region.cy - h * 0.5, h * 0.22, base.icon, 0.3);
};

const motifChips = (b: Builder, region: Region, concepts: Concept[], portrait: boolean): void => {
    const { aspect, style, language } = b.input;
    const items = concepts.slice(0, 3);
    const rowH = portrait ? 8.5 : 14;
    const w = region.hw * 2;
    items.forEach((c, i) => {
        const y = region.cy - (items.length * rowH) / 2 + i * (rowH + 2.5);
        const x = region.cx - region.hw;
        const chip = b.add({
            id: `chip${i}`,
            type: 'shape',
            shape: 'rounded',
            position: { x: r2(x), y: r2(y), width: r2(w), height: r2(rowH) },
            style: { background: b.soft(0.16), ...radiusStyle(style.cardShape) },
            entrance: 'scale',
            delaySec: b.at(c.at),
        });
        void chip;
        const ih = rowH * 0.62;
        const ibox = square(x + (ih / aspect) / 2 + 1.5, y + rowH / 2, ih, aspect);
        b.add({ id: `chip${i}-icon`, type: 'icon', icon: c.icon, position: ibox, style: { color: b.palette.accent }, entrance: 'scale', delaySec: b.at(c.at + 0.12) });
        b.add({
            id: `chip${i}-text`,
            type: 'text',
            role: 'body',
            text: c.word.slice(0, 24),
            position: { x: r2(x + ih / aspect + 3.5), y: r2(y), width: r2(w - ih / aspect - 5), height: r2(rowH) },
            style: { color: b.palette.text, fontSize: portrait ? 36 : 34, fontWeight: 700 },
            entrance: 'fade',
            delaySec: b.at(c.at + 0.15),
        });
    });
};

// ---------------------------------------------------------------------------------------------------------------------
// Headline: kinetic typography
// ---------------------------------------------------------------------------------------------------------------------

const DANGLING = new Set(['a', 'an', 'the', 'on', 'in', 'of', 'to', 'and', 'or', 'for', 'with', 'at', 'by', 'from', 'is', 'are', 'that', 'which', 'then', 'but', 'so', 'when', 'as', 'while', 'في', 'من', 'على', 'إلى', 'و', 'مع', 'عن']);

/** At most 7 words, cut at a clause break when one exists, never ending on a dangling word ("begins on a"). */
export const headlineTokens = (text: string): string[] => {
    let cut = text.split(/\s+/u).filter(Boolean).slice(0, 7);
    const brk = cut.findIndex((t, i) => i >= 2 && /[,;:.!?،؛]$/u.test(t));
    if (brk >= 0) cut = cut.slice(0, brk + 1);
    while (cut.length > 2 && DANGLING.has(clean(cut[cut.length - 1]).toLowerCase())) cut.pop();
    if (cut.length) cut[cut.length - 1] = cut[cut.length - 1].replace(/[,;:،؛]+$/u, '');
    return cut;
};

/**
 * The headline as revealed word runs: one layer per line, each word a span revealed at its own time.
 *
 * Wrapping still uses the width estimate, but the estimate now only decides which words share a
 * line. The words inside a line are placed by the browser in one inline flow, so a wrong advance
 * width costs an unbalanced line and can never draw a word over another word. One box per line is
 * also what makes RTL correct: the engine right-aligns the box for a right-to-left locale, so the
 * words flow from the right edge inwards in reading order and no position needs mirroring.
 */
const kineticHeadline = (b: Builder, text: string, area: Box, size: number, words: ComposeWord[], concepts: Concept[]): number => {
    const { aspect, style, language } = b.input;
    const tokens = headlineTokens(text);
    if (tokens.length === 0) return area.y;
    const charH = (size / 1080) * 100; // average glyph advance in stage-height %
    const charW = charH / aspect;
    const lineH = ((size * 1.3) / 1080) * 100;
    const gap = charW * 0.28;
    type Token = { tok: string; at: number; accent: boolean };
    const lines: Token[][] = [];
    let current: Token[] = [];
    let used = 0;
    tokens.forEach((tok, i) => {
        const w = Math.max(charW * 0.6, wordEm(tok, language === 'ar') * charW * 1.04 + charW * 0.1);
        if (current.length > 0 && (used + w > area.width || current.length >= MAX_WORDS_PER_LAYER)) {
            lines.push(current);
            current = [];
            used = 0;
        }
        const spoken = words.find((s) => clean(s.token).toLowerCase() === clean(tok).toLowerCase());
        current.push({
            tok,
            at: spoken ? spoken.startSec : 0.25 + i * 0.22,
            accent: concepts.some((c) => clean(c.word).toLowerCase() === clean(tok).toLowerCase()),
        });
        used += w + gap;
    });
    if (current.length > 0) lines.push(current);
    lines.forEach((line, i) => {
        b.add({
            id: `h${i}`,
            type: 'text',
            role: 'headline',
            text: line.map((w) => w.tok).join(' '),
            words: line.map((w) => ({ text: w.tok, at: r2(w.at), ...(w.accent ? { color: b.palette.accent } : {}) })),
            position: { x: r2(area.x), y: r2(area.y + i * lineH), width: r2(area.width), height: r2(lineH) },
            style: { color: b.palette.text, fontSize: size, fontWeight: style.fontWeight },
            entrance: 'none',
            emphasis: 'none',
        });
    });
    return area.y + lines.length * lineH;
};

// ---------------------------------------------------------------------------------------------------------------------
// Scene
// ---------------------------------------------------------------------------------------------------------------------

export interface ComposedScene {
    layers: MotionLayer[];
    motif: MotifKind;
    concepts: Concept[];
}

export const composeScene = (input: ComposeInput): ComposedScene => {
    const { aspect, style, durationSec } = input;
    const portrait = aspect < 1;
    const cap = Math.max(0.6, durationSec * 0.8);
    const b = new Builder(input, cap);
    const feel = FEEL[style.feel];
    const narration = input.narration || `${input.label} ${input.headline}`;
    const words = timedWords(narration, durationSec, input.words);
    const concepts = extractConcepts(words, durationSec, 3);
    const motif = chooseMotif(narration, concepts, input.index);

    // Backdrop: solid background and two slow blobs that drift against the camera (parallax).
    b.add({ id: 'bg', type: 'background', position: { x: 0, y: 0, width: 100, height: 100 }, style: { background: style.palette.background }, entrance: 'none', exit: 'none' }, 0);
    const blobA = b.add({
        id: 'blob-a',
        type: 'shape',
        shape: 'blob',
        position: portrait ? { x: 40, y: 4, width: 70, height: 34 } : { x: 54, y: 6, width: 44, height: 62 },
        style: { background: b.soft(0.045) },
        entrance: 'blur',
        emphasis: 'float',
    }, 1);
    const blobB = b.add({
        id: 'blob-b',
        type: 'shape',
        shape: 'blob',
        position: portrait ? { x: -10, y: 62, width: 60, height: 30 } : { x: -6, y: 58, width: 34, height: 48 },
        style: { background: b.soft(0.03) },
        entrance: 'blur',
        emphasis: 'none',
        delaySec: 0.2,
    }, 1);

    // Chrome: topic pill and the scene counter. No topic means no pill.
    if (input.topic?.trim()) {
        b.add({ id: 'pill', type: 'shape', shape: 'rounded', position: { x: 6, y: 5, width: portrait ? 46 : 26, height: 6.5 }, style: { background: b.soft(0.22), ...radiusStyle(style.cardShape) }, entrance: 'fade' });
        b.add({ id: 'pill-text', type: 'text', role: 'badge', text: input.topic.trim().slice(0, 48), position: { x: 7.5, y: 5, width: portrait ? 43 : 23, height: 6.5 }, style: { color: style.palette.text, fontSize: 24, fontWeight: 700 }, entrance: 'fade' });
    }
    b.add({ id: 'index', type: 'text', role: 'badge', text: `${input.index + 1}/${input.total}`, position: { x: 84, y: 5, width: 10, height: 6.5 }, style: { color: style.palette.muted, fontSize: 24, fontWeight: 600 }, entrance: 'fade' });

    // Text column and hero region from the real aspect.
    const textArea: Box = portrait ? { x: 8, y: 14, width: 84, height: 24 } : { x: 6, y: 30, width: 44, height: 40 };
    const region: Region = portrait ? { cx: 50, cy: 66, hw: 40, hh: 24 } : { cx: 75, cy: 50, hw: 19, hh: 32 };
    const hSize = portrait ? 66 : 74;

    if (input.label.trim() && input.label.trim().toLowerCase() !== input.headline.trim().toLowerCase()) {
        b.add({
            id: 'label',
            type: 'text',
            role: 'label',
            text: input.label.trim().slice(0, 40),
            position: { x: textArea.x, y: r2(textArea.y - 6), width: textArea.width, height: 5 },
            style: { color: style.palette.accent, fontSize: 30, fontWeight: 700 },
            entrance: feel.enter as MotionLayer['entrance'],
            delaySec: b.at(0.1),
        });
    }
    const bottom = kineticHeadline(b, input.headline || input.label, textArea, hSize, words, concepts);
    b.add({
        id: 'rule',
        type: 'line',
        position: { x: textArea.x, y: r2(bottom + 1), width: 14, height: 0.9 },
        style: { background: style.palette.accent },
        entrance: 'slide-start',
        delaySec: b.at(0.9),
    });

    switch (motif) {
        case 'flow':
            motifFlow(b, region, concepts.length >= 2 ? concepts : [...concepts, { icon: 'check', word: '', at: durationSec * 0.5 }], portrait);
            break;
        case 'cycle':
            motifCycle(b, region, concepts.length ? concepts : [{ icon: 'sparkle', word: '', at: 0.4 }], durationSec);
            break;
        case 'stat':
            motifStat(b, region, narration, concepts, durationSec);
            break;
        default:
            motifChips(b, region, concepts.length ? concepts : [{ icon: 'sparkle', word: input.label || '...', at: 0.4 }], portrait);
    }

    // Camera. Alternates per scene; hero layers move more than the backdrop for parallax.
    const cam = (['push', 'pan-start', 'push', 'pan-end'] as const)[input.index % 4];
    for (const layer of b.layers) {
        if (layer.id === 'bg') continue;
        const isBlob = layer.id.startsWith('blob');
        const isHero = !layer.id.startsWith('h') && layer.id !== 'label' && layer.id !== 'rule' && layer.id !== 'pill' && layer.id !== 'pill-text' && layer.id !== 'index';
        if (!isBlob && !isHero) continue;
        applyCamera(layer, cam, feel.drift, isBlob ? 0.4 : 1);
    }
    void blobA;
    void blobB;

    return { layers: b.layers.slice(0, MAX_LAYERS_PER_SCENE), motif, concepts };
};
