import type { MotionLayer } from './motion.schema';
import type { MotionIconName } from './motion-icons';

/**
 * Deterministic scene templates for the motion director. They only use the closed motion.v1 primitives (icon, shape,
 * line, text, entrances, emphasis, delaySec), so nothing here can emit markup or reach an unvetted renderer path.
 * No brand is hard-coded: the topic pill shows the Project title, and with no title the pill is simply omitted.
 */
/**
 * The look a template is drawn in. It is data, not code: the platform ships presets but never a fixed brand, and a
 * user's own identity (palette, motion feel) can fill the same shape. Mapping from identity.v1 is in styleFromIdentity.
 */
export interface TemplateStyle {
    id: string;
    palette: { background: string; accent: string; text: string; muted: string };
    cardShape: 'pill' | 'rounded' | 'square';
    feel: 'calm' | 'snappy' | 'bouncy' | 'crisp';
    fontWeight: 600 | 700 | 800;
}

export const STYLE_PRESETS: Record<string, TemplateStyle> = {
    'clean-light': {
        id: 'clean-light',
        palette: { background: '#F6F7FB', accent: '#2563EB', text: '#0F172A', muted: '#475569' },
        cardShape: 'square',
        feel: 'calm',
        fontWeight: 700,
    },
    'neon-pop': {
        id: 'neon-pop',
        palette: { background: '#12081F', accent: '#F43F9D', text: '#FFFFFF', muted: '#C4B5FD' },
        cardShape: 'pill',
        feel: 'bouncy',
        fontWeight: 800,
    },
    // Zero Dev is one preset among the others, never a platform default. Values mirror ZERO_DEV_IDENTITY.
    'zero-dev': {
        id: 'zero-dev',
        palette: { background: '#08090B', accent: '#00E07A', text: '#F4F7F6', muted: '#8B9499' },
        cardShape: 'rounded',
        feel: 'snappy',
        fontWeight: 700,
    },
    'night-green': {
        id: 'night-green',
        palette: { background: '#07110E', accent: '#2EE6A6', text: '#F2FFFA', muted: '#8FB9AA' },
        cardShape: 'rounded',
        feel: 'snappy',
        fontWeight: 700,
    },
};

export const STYLE_PRESET_IDS = Object.keys(STYLE_PRESETS) as [string, ...string[]];

/**
 * Which look a video uses: the project's own choice wins, then the user's, and with neither the director keeps its
 * existing per-profile layouts (nothing changes for anyone who has not chosen a style). Unknown ids are ignored.
 */
export const resolveTemplateStyle = (projectPreset?: string | null, userPreset?: string | null): TemplateStyle | undefined => {
    for (const id of [projectPreset, userPreset]) {
        if (id && Object.prototype.hasOwnProperty.call(STYLE_PRESETS, id)) return STYLE_PRESETS[id];
    }
    return undefined;
};

const FEEL = {
    calm: { ring: 'fade', icon: 'fade', label: 'fade', head: 'rise', chip: 'rise', stagger: 0.55, pulse: 'none' },
    snappy: { ring: 'scale', icon: 'scale', label: 'slide-start', head: 'slide-start', chip: 'slide-start', stagger: 0.3, pulse: 'none' },
    bouncy: { ring: 'pop', icon: 'pop', label: 'pop', head: 'pop', chip: 'pop', stagger: 0.38, pulse: 'pulse' },
    // Explainer motion: everything arrives promptly and settles, with no overshoot. It exists so an
    // educational video does not move exactly like the no-purpose fallback.
    crisp: { ring: 'slide-up', icon: 'blur', label: 'fade', head: 'rise', chip: 'rise', stagger: 0.36, pulse: 'none' },
} as const;
const RADIUS = { pill: 50, rounded: 20, square: 2 } as const;

export interface IconHeroInput {
    topic?: string;
    index: number;
    total: number;
    durationSec: number;
    label: string;
    headline: string;
    body: string;
    style: TemplateStyle;
    /** Canvas width / height, so circles stay circles. */
    aspect?: number;
}

/** Keyword -> icon, Arabic and English. First match wins; scenes with no match rotate through DEFAULT_ICONS. */
const ICON_KEYWORDS: ReadonlyArray<[RegExp, MotionIconName]> = [
    [/(سرع|فوري|بسرعة|speed|fast|quick|instant|power)/iu, 'bolt'],
    [/(وقت|دقيق|ساعة|ثانية|time|minute|hour|clock|schedule)/iu, 'clock'],
    [/(أمان|حماي|ثقة|secure|safe|trust|protect|privacy)/iu, 'shield'],
    [/(نمو|زياد|ارباح|أرباح|مبيعات|grow|increase|sales|revenue|boost|rise)/iu, 'trending-up'],
    [/(سعر|فلوس|مال|خصم|عرض|price|cost|save|deal|offer|discount|free)/iu, 'dollar'],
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
    [/(ابدأ|تشغيل|جرب|start|launch|try|play|demo)/iu, 'play'],
    [/(تم|جاهز|نجاح|done|ready|success|complete|enjoy)/iu, 'check'],
];
const DEFAULT_ICONS: MotionIconName[] = ['sparkle', 'star', 'bolt', 'trending-up', 'check'];

export const pickIcon = (text: string, index: number): MotionIconName => {
    for (const [pattern, icon] of ICON_KEYWORDS) if (pattern.test(text)) return icon;
    return DEFAULT_ICONS[index % DEFAULT_ICONS.length];
};

/** Up to three short phrases for the chips: split on punctuation, else on word groups. */
export const chipsFrom = (body: string, headline: string): string[] => {
    const clean = body.replace(/\s+/g, ' ').trim();
    const parts = clean
        .split(/[,،;؛.!?؟]|\s[-–]\s/u)
        .map((p) => p.trim())
        .filter((p) => p.length >= 2 && p !== headline);
    let chips = parts.slice(0, 3);
    if (chips.length < 2) {
        const words = clean.split(' ').filter(Boolean);
        chips = [];
        for (let i = 0; i < words.length && chips.length < 3; i += 3) chips.push(words.slice(i, i + 3).join(' '));
    }
    return chips
        .map((c) => (Array.from(c).length > 26 ? `${Array.from(c).slice(0, 25).join('')}…` : c))
        .filter(Boolean)
        .slice(0, 3);
};

const base = { transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, keyframes: [] as MotionLayer['keyframes'] };

/** The engine drives layer opacity itself, so soft tints are pre-blended into solid colours instead of using style.opacity. */
const tint = (fg: string, bg: string, a: number): string => {
    const ch = (h: string, i: number): number => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
    const mix = (i: number): string => Math.round(ch(fg, i) * a + ch(bg, i) * (1 - a)).toString(16).padStart(2, '0');
    return `#${mix(0)}${mix(1)}${mix(2)}`.toUpperCase();
};

export const iconHeroLayers = (input: IconHeroInput): MotionLayer[] => {
    const palette = input.style.palette;
    const feel = FEEL[input.style.feel];
    const radius = RADIUS[input.style.cardShape];
    const weight = input.style.fontWeight;
    const aspect = input.aspect ?? 16 / 9;
    const portrait = aspect < 1;
    const soft = (a: number): string => tint(palette.accent, palette.background, a);
    const cap = Math.max(0.6, input.durationSec * 0.7);
    const at = (seconds: number): number => Number(Math.min(seconds, cap).toFixed(2));
    const layers: MotionLayer[] = [];

    layers.push({
        ...base,
        id: 'bg',
        type: 'background',
        z: 0,
        position: { x: 0, y: 0, width: 100, height: 100 },
        style: { background: palette.background },
        entrance: 'none',
        exit: 'none',
        emphasis: 'none',
    });
    layers.push({
        ...base,
        id: 'glow',
        type: 'shape',
        shape: 'blob',
        z: 1,
        position: portrait ? { x: 30, y: 8, width: 70, height: 36 } : { x: 52, y: 8, width: 40, height: 60 },
        style: { background: soft(0.12) },
        entrance: 'blur',
        exit: 'fade',
        emphasis: 'float',
    });

    // Chrome: topic pill + scene index. No topic means no pill (never a fallback brand).
    if (input.topic?.trim()) {
        layers.push({
            ...base,
            id: 'pill',
            type: 'shape',
            shape: 'rounded',
            z: 2,
            position: { x: 8, y: 5, width: 34, height: 7 },
            style: { background: soft(0.22), borderRadius: radius },
            entrance: 'fade',
            exit: 'fade',
            emphasis: 'none',
        });
        layers.push({
            ...base,
            id: 'pill-text',
            type: 'text',
            z: 3,
            role: 'badge',
            text: input.topic.trim().slice(0, 60),
            position: { x: 10, y: 5, width: 30, height: 7 },
            style: { color: palette.text, fontSize: 26, fontWeight: 700 },
            entrance: 'fade',
            exit: 'fade',
            emphasis: 'none',
        });
    }
    layers.push({
        ...base,
        id: 'index',
        type: 'text',
        z: 3,
        role: 'badge',
        text: `${input.index + 1}/${input.total}`,
        position: { x: 80, y: 5, width: 12, height: 7 },
        style: { color: palette.muted, fontSize: 26, fontWeight: 600 },
        entrance: 'fade',
        exit: 'fade',
        emphasis: 'none',
    });

    // Icon hero: a ring that pops in, the icon draws itself on inside it.
    const ringH = portrait ? 20 : 30;
    const ringW = Number(((ringH / aspect)).toFixed(2));
    const iconH = portrait ? 11 : 17;
    const iconW = Number((iconH / aspect).toFixed(2));
    const rx = portrait ? Number(((100 - ringW) / 2).toFixed(2)) : 8;
    const ry = portrait ? 14 : 16;
    layers.push({
        ...base,
        id: 'ring',
        type: 'shape',
        shape: 'circle',
        z: 2,
        position: { x: rx, y: ry, width: ringW, height: ringH },
        style: { background: soft(0.2) },
        entrance: feel.ring,
        exit: 'fade',
        emphasis: 'pulse',
        delaySec: at(0.1),
    });
    layers.push({
        ...base,
        id: 'icon',
        type: 'icon',
        icon: pickIcon(`${input.label} ${input.headline} ${input.body}`, input.index),
        z: 4,
        position: { x: Number((rx + (ringW - iconW) / 2).toFixed(2)), y: Number((ry + (ringH - iconH) / 2).toFixed(2)), width: iconW, height: iconH },
        style: { color: palette.accent },
        entrance: feel.icon,
        exit: 'fade',
        emphasis: 'none',
        delaySec: at(0.35),
    });

    // Text column next to the ring.
    const colX = portrait ? 8 : Number((8 + ringW + 3).toFixed(2));
    const colW = Number((92 - colX).toFixed(2));
    const ty = portrait ? 40 : 17;
    const labelText = input.label.trim();
    const headlineText = input.headline.trim();
    // A label that repeats the headline would print the same line twice.
    if (labelText && labelText.toLowerCase() !== headlineText.toLowerCase()) {
        layers.push({
            ...base,
            id: 'label',
            type: 'text',
            z: 4,
            role: 'label',
            text: labelText.slice(0, 80),
            position: { x: colX, y: ty, width: colW, height: 5 },
            style: { color: palette.accent, fontSize: 30, fontWeight: 700 },
            entrance: feel.label,
            exit: 'fade',
            emphasis: 'none',
            delaySec: at(0.45),
        });
    }
    layers.push({
        ...base,
        id: 'headline',
        type: 'text',
        z: 4,
        role: 'headline',
        text: input.headline.slice(0, 200),
        position: { x: colX, y: ty + (portrait ? 6 : 8), width: colW, height: portrait ? 14 : 21 },
        style: { color: palette.text, fontSize: 56, fontWeight: weight },
        entrance: feel.head,
        exit: 'fade',
        emphasis: 'none',
        delaySec: at(0.6),
    });
    layers.push({
        ...base,
        id: 'rule',
        type: 'line',
        z: 4,
        position: { x: colX, y: ty + (portrait ? 21 : 30), width: 16, height: 1 },
        style: { background: palette.accent },
        entrance: 'slide-start',
        exit: 'fade',
        emphasis: 'none',
        delaySec: at(0.9),
    });

    // Chips pop in one after another, timed inside the scene.
    const chips = chipsFrom(input.body, input.headline);
    const chipW = portrait ? 84 : 26;
    chips.forEach((text, i) => {
        const x = portrait ? 8 : 8 + i * (chipW + 2);
        const cy = portrait ? 66 + i * 9 : 54;
        const chH = portrait ? 7 : 9;
        const delay = at(1.1 + i * feel.stagger);
        layers.push({
            ...base,
            id: `chip-${i}`,
            type: 'shape',
            shape: 'rounded',
            z: 2,
            position: { x, y: cy, width: chipW, height: chH },
            style: { background: soft(0.16), borderRadius: radius },
            entrance: feel.chip,
            exit: 'fade',
            emphasis: i === 0 ? 'pulse' : 'none',
            delaySec: delay,
        });
        layers.push({
            ...base,
            id: `chip-text-${i}`,
            type: 'text',
            z: 4,
            role: 'body',
            text,
            position: { x: x + 1.5, y: cy, width: chipW - 3, height: chH },
            style: { color: palette.text, fontSize: 28, fontWeight: 600 },
            entrance: 'fade',
            exit: 'fade',
            emphasis: 'none',
            delaySec: delay + 0.1,
        });
    });
    return layers;
};
