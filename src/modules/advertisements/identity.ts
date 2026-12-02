import { z } from 'zod';

/**
 * identity.v1 - the editable brand identity that drives how an animated video
 * looks and moves (palette, type, motion language, frame layout).
 *
 * Pure data and pure functions only: no I/O, no network, no keys. The Zero Dev
 * identity is the reference default; `deriveIdentity` builds a per-user
 * identity from profile data and every field stays editable afterwards.
 */
export const IDENTITY_VERSION = 'identity.v1' as const;

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Expected a #RRGGBB colour');

export const identityPaletteSchema = z.object({
    background: hexColor,
    backgroundAlt: hexColor,
    surface: hexColor,
    surfaceAlt: hexColor,
    line: hexColor,
    lineSoft: hexColor,
    accent: hexColor,
    accentDim: hexColor,
    accent2: hexColor,
    danger: hexColor,
    text: hexColor,
    muted: hexColor,
});

export const identityTypographySchema = z.object({
    profile: z.enum(['arabic', 'latin']),
    treatment: z.enum(['precision', 'editorial', 'friendly']),
});

export const identityMotionSchema = z.object({
    easing: z.enum(['linear', 'ease-in', 'ease-out', 'ease-in-out']),
    entrance: z.enum(['rise', 'fade', 'slide', 'scale', 'blur']),
    entranceSec: z.number().min(0.1).max(2),
    staggerSec: z.number().min(0).max(1),
    emphasis: z.enum(['none', 'float', 'pulse']),
    transition: z.enum(['fade', 'slide', 'none']),
    transitionSec: z.number().min(0).max(1.5),
    packetSpeed: z.number().min(0.25).max(3),
});

export const identityLayoutSchema = z.object({
    width: z.number().int().min(320).max(3840),
    height: z.number().int().min(320).max(3840),
    fps: z.number().int().min(12).max(60),
    captionSize: z.number().int().min(24).max(160),
    captionMaxWidth: z.number().int().min(200).max(3000),
    captionBaselineY: z.number().int().min(0).max(3840),
    safeTop: z.number().int().min(0).max(600),
    safeBottom: z.number().int().min(0).max(600),
});

export const identitySchema = z.object({
    version: z.literal(IDENTITY_VERSION),
    brand: z.string().trim().min(1).max(80),
    palette: identityPaletteSchema,
    typography: identityTypographySchema,
    motion: identityMotionSchema,
    layout: identityLayoutSchema,
});

export type Identity = z.infer<typeof identitySchema>;
export type IdentityPalette = z.infer<typeof identityPaletteSchema>;

export type IdentityOrientation = 'vertical' | 'landscape';

const LAYOUTS: Record<IdentityOrientation, Identity['layout']> = {
    vertical: {
        width: 1080,
        height: 1920,
        fps: 25,
        captionSize: 70,
        captionMaxWidth: 900,
        captionBaselineY: 1520,
        safeTop: 140,
        safeBottom: 200,
    },
    landscape: {
        width: 1920,
        height: 1080,
        fps: 25,
        captionSize: 56,
        captionMaxWidth: 1500,
        captionBaselineY: 900,
        safeTop: 80,
        safeBottom: 120,
    },
};

/** Zero Dev reference identity (dark surface, green accent, precise motion). */
export const ZERO_DEV_IDENTITY: Identity = {
    version: IDENTITY_VERSION,
    brand: 'Zero Dev',
    palette: {
        background: '#08090B',
        backgroundAlt: '#0C0E11',
        surface: '#121417',
        surfaceAlt: '#181B1F',
        line: '#252A2F',
        lineSoft: '#1A1E22',
        accent: '#00E07A',
        accentDim: '#0E3D2A',
        accent2: '#FFB020',
        danger: '#FF5C5C',
        text: '#F4F7F6',
        muted: '#8B9499',
    },
    typography: { profile: 'arabic', treatment: 'precision' },
    motion: {
        easing: 'ease-out',
        entrance: 'rise',
        entranceSec: 0.5,
        staggerSec: 0.09,
        emphasis: 'float',
        transition: 'fade',
        transitionSec: 0.45,
        packetSpeed: 1,
    },
    layout: LAYOUTS.vertical,
};

export interface IdentityProfileInput {
    /** Brand or person name shown on the intro card. */
    name?: string | null;
    niche?: string | null;
    tone?: string | null;
    /** Optional brand colour (#RRGGBB) already stored in the platform. */
    brandColor?: string | null;
    language?: 'ar' | 'en' | null;
    orientation?: IdentityOrientation | null;
}

const hexToRgb = (hex: string): [number, number, number] => [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
];

const rgbToHex = (r: number, g: number, b: number): string =>
    `#${[r, g, b]
        .map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase()}`;

/** Mixes `hex` toward `target` by `amount` (0..1). */
export const mixHex = (hex: string, target: string, amount: number): string => {
    const a = hexToRgb(hex);
    const b = hexToRgb(target);
    return rgbToHex(
        a[0] + (b[0] - a[0]) * amount,
        a[1] + (b[1] - a[1]) * amount,
        a[2] + (b[2] - a[2]) * amount
    );
};

const hslToHex = (h: number, s: number, l: number): string => {
    const k = (n: number) => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return rgbToHex(f(0) * 255, f(8) * 255, f(4) * 255);
};

const NICHE_HUES: Array<[RegExp, number]> = [
    [/tech|code|dev|software|ai|برمج|تقني/i, 152],
    [/health|fit|food|nutrition|water|صح|رياض|اكل|غذ/i, 168],
    [/finance|money|invest|business|مال|استثمار|اعمال/i, 42],
    [/beauty|fashion|style|جمال|موضة/i, 330],
    [/edu|learn|school|course|تعليم|دورة/i, 210],
    [/travel|food|restaurant|سفر|مطعم/i, 18],
];

const TONE_MOTION: Array<[RegExp, Partial<Identity['motion']>]> = [
    [/playful|fun|friendly|energetic|مرح|حماس/i, { entrance: 'scale', emphasis: 'pulse', entranceSec: 0.45, staggerSec: 0.12 }],
    [/calm|elegant|luxury|serious|هادئ|راقي|جاد/i, { entrance: 'fade', emphasis: 'none', entranceSec: 0.7, staggerSec: 0.14, transitionSec: 0.6 }],
];

/**
 * Builds an identity from profile data. Deterministic: same input, same
 * output. Falls back to the Zero Dev reference for anything unknown, and a
 * valid brand colour always wins over the derived accent.
 */
export const deriveIdentity = (input: IdentityProfileInput = {}): Identity => {
    const name = (input.name ?? '').trim();
    const niche = (input.niche ?? '').trim();
    const tone = (input.tone ?? '').trim();
    const base = ZERO_DEV_IDENTITY;

    let accent = base.palette.accent;
    if (input.brandColor && /^#[0-9a-fA-F]{6}$/.test(input.brandColor)) {
        accent = input.brandColor.toUpperCase();
    } else if (niche) {
        const matched = NICHE_HUES.find(([re]) => re.test(niche));
        // Unknown niche keeps the reference accent rather than a random hue.
        if (matched) accent = hslToHex(matched[1], 0.9, 0.5);
    }

    const motion: Identity['motion'] = { ...base.motion };
    for (const [re, patch] of TONE_MOTION) if (re.test(tone)) Object.assign(motion, patch);

    const orientation = input.orientation ?? 'vertical';
    const identity: Identity = {
        version: IDENTITY_VERSION,
        brand: name.slice(0, 80) || base.brand,
        palette: {
            ...base.palette,
            accent,
            accentDim: mixHex(accent, base.palette.background, 0.78),
        },
        typography: {
            profile: input.language === 'en' ? 'latin' : 'arabic',
            treatment: base.typography.treatment,
        },
        motion,
        layout: { ...LAYOUTS[orientation] },
    };
    return identitySchema.parse(identity);
};

/** Validates user-edited identity JSON; returns the parsed identity or the Zod error. */
export const parseIdentity = (value: unknown) => identitySchema.safeParse(value);
