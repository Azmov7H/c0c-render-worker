import { z } from 'zod';

import { deriveTheme, ensureContrast, mix, type ThemeTokens } from './scene-theme';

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

/**
 * The channel's own mark: one short label, drawn top right on every scene.
 *
 * It is the project's identity rather than the platform's, because the reference a person sent is a
 * channel's own small white mark in the corner of every shot, not one global logo. Optional on the
 * schema so every identity stored before this existed still parses and still renders.
 */
export const identityMarkSchema = z.object({
    text: z.string().trim().min(1).max(28),
});

export const identitySchema = z.object({
    version: z.literal(IDENTITY_VERSION),
    brand: z.string().trim().min(1).max(80),
    mark: identityMarkSchema.optional(),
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

/**
 * The identity a project gets when nobody has chosen one.
 *
 * A channel's look is not one global theme: the platform sets the family (its hue, its typographic
 * treatment and how it moves), and the topic moves the accent inside that family and picks the
 * entrance, so two projects on the same platform never come out the same while a platform stays
 * recognisable across its videos. Deterministic: the same platform, topic and format always produce
 * the same identity, so a re-render does not drift. Nothing here is anybody's brand colour; a stored
 * brand colour or an edited identity always wins over this.
 */
export interface ProjectIdentityInput {
    platform: string;
    topic?: string | null;
    /** The channel or project name the mark is derived from, when the project has one. */
    channelName?: string | null;
    durationSec?: number | null;
    language?: string | null;
    aspectRatio?: string | null;
}

interface PlatformFeel {
    hue: number;
    treatment: Identity['typography']['treatment'];
    motion: Partial<Identity['motion']>;
}

const PLATFORM_FEEL: Record<string, PlatformFeel> = {
    youtube: {
        hue: 8,
        treatment: 'editorial',
        motion: { entrance: 'rise', entranceSec: 0.6, staggerSec: 0.12, transition: 'fade', transitionSec: 0.55, emphasis: 'none', easing: 'ease-out' },
    },
    tiktok: {
        hue: 330,
        treatment: 'friendly',
        motion: { entrance: 'scale', entranceSec: 0.35, staggerSec: 0.08, transition: 'slide', transitionSec: 0.3, emphasis: 'pulse', easing: 'ease-out' },
    },
    instagram: {
        hue: 288,
        treatment: 'editorial',
        motion: { entrance: 'blur', entranceSec: 0.45, staggerSec: 0.1, transition: 'fade', transitionSec: 0.4, emphasis: 'float', easing: 'ease-in-out' },
    },
    facebook: {
        hue: 212,
        treatment: 'precision',
        motion: { entrance: 'slide', entranceSec: 0.5, staggerSec: 0.1, transition: 'slide', transitionSec: 0.45, emphasis: 'none', easing: 'ease-in-out' },
    },
};

const DEFAULT_FEEL: PlatformFeel = { hue: 152, treatment: 'precision', motion: {} };

/** FNV-1a over the platform and topic, so the same pair always lands on the same identity. */
const seedOf = (value: string): number => {
    let hash = 0x811c9dc5;
    for (let i = 0; i < value.length; i += 1) {
        hash ^= value.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    return hash >>> 0;
};

/**
 * How far a topic may turn the accent inside its platform's family, in degrees. The closest two
 * platform hues are 38 apart (YouTube at 8 and TikTok at 330), so +-16 leaves every family at least
 * 6 degrees from its neighbour: wide enough that two topics are visibly different, narrow enough
 * that two channels can never land on the same accent, which is what +-50 used to do.
 */
const HUE_SPREAD = 16;

/**
 * The short text a channel's mark carries.
 *
 * A mark is a label, not a title: the reference holds one short word or a name, so a long project
 * title is cut to its first words rather than shrunk to fit. Pure and deterministic, so the same
 * project always carries the same mark.
 */
export const channelMarkText = (name?: string | null): string | null => {
    const cleaned = String(name ?? '')
        .replace(/\u0640/g, '') // kashida: a stretched letter is not part of a name
        .replace(/^[@#\s]+/, '')
        .replace(/\s+/g, ' ')
        .trim();
    if (!cleaned) return null;
    const words = cleaned.split(' ').slice(0, 3).join(' ');
    const chars = Array.from(words);
    return (chars.length > 24 ? chars.slice(0, 24).join('').trim() : words) || null;
};

/** The name a platform's own channel goes by, for a project that has no name of its own yet. */
const PLATFORM_MARK: Record<string, string> = {
    youtube: 'YouTube',
    tiktok: 'TikTok',
    instagram: 'Instagram',
    facebook: 'Facebook',
};

/**
 * The words a label carries, with the marks that differ between two spellings of the same words
 * removed: tatweel, the vowel signs, punctuation, case and runs of space.
 *
 * Used to answer one question only - is this mark the same words as the title already on the frame -
 * so a project titled with a question mark and a mark without one still counts as the same title.
 */
const labelWords = (value?: string | null): string =>
    String(value ?? '')
        .replace(/[\u0640\u064B-\u0652]/g, '')
        .replace(/[^\p{L}\p{N} ]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();

/**
 * The mark a frame draws for a project: its own when it has one, otherwise one derived from the
 * project (its name, then its platform). Never a hardcoded platform brand, and never somebody
 * else's channel: a project with nothing to derive from draws no mark at all.
 */
export const channelMarkFor = (project: {
    identity?: unknown;
    channelName?: string | null;
    platform?: string | null;
}): string | null => {
    const stored = parseIdentity(project.identity);
    const own = stored.success ? stored.data.mark?.text : undefined;
    return (
        channelMarkText(own) ??
        channelMarkText(project.channelName) ??
        PLATFORM_MARK[String(project.platform ?? '').toLowerCase()] ??
        null
    );
};

export const deriveProjectIdentity = (input: ProjectIdentityInput): Identity => {
    const platform = String(input.platform ?? '').toLowerCase();
    const feel = PLATFORM_FEEL[platform] ?? DEFAULT_FEEL;
    const topic = (input.topic ?? '').trim().toLowerCase();
    // A channel of its own moves the accent inside its platform's family, so two channels on the same
    // platform telling the same story do not come out byte-identical (Ali, 17 Dec: one style for every
    // channel is not what he wants). The platform still owns the family: the spread stays at HUE_SPREAD,
    // so a channel can never wander into another platform's hue.
    const channel = (input.channelName ?? '').trim().toLowerCase();
    const channelSeed = channel && channel !== topic ? `:${channel}` : '';
    const seed = seedOf(`${platform}:${topic}${channelSeed}`);
    const base = ZERO_DEV_IDENTITY;

    // topics on one platform are visibly different and neither wanders off the platform's colour.
    // The topic turns the accent inside the platform's family, and the family window has to stay
    // narrower than the gap between two platforms: at +-50 degrees a YouTube topic could land on
    // Instagram's hue and the two channels came out byte-identical. +-16 keeps the families apart
    // and the topic still moves hue, saturation and lightness.
    const hue = (feel.hue + (topic ? (seed % (HUE_SPREAD * 2 + 1)) - HUE_SPREAD : 0) + 360) % 360;
    const saturation = topic ? 0.58 + ((seed >>> 5) % 5) * 0.09 : 0.82;
    const lightness = topic ? 0.4 + ((seed >>> 9) % 6) * 0.045 : 0.52;
    const accent = hslToHex(hue, saturation, lightness);
    const accent2 = hslToHex((hue + 150) % 360, 0.7, 0.58);
    const background = mixHex(base.palette.background, accent, topic ? 0.1 : 0.06);
    const surface = mixHex(base.palette.surface, accent, topic ? 0.08 : 0.05);
    // A bad number keeps its own red, because a warning must never read as brand colour. It takes
    // this channel's chroma and lightness so it sits in the palette instead of being the same
    // stock red on every channel.
    const danger = ensureContrast(
        hslToHex(352, Math.min(0.9, Math.max(0.35, saturation)), Math.min(0.68, Math.max(0.5, lightness))),
        surface,
        4.5
    );

    // The platform owns how a scene arrives and how it lands. The topic only changes the pace,
    // because a topic that picked its own entrance gave two channels the same signature, which is
    // the one thing the platform is supposed to hold across its videos.
    const motion: Identity['motion'] = { ...base.motion, ...feel.motion };
    if (topic) {
        const pace = 0.85 + ((seed >>> 3) % 5) * 0.075;
        const stagger = 0.85 + ((seed >>> 7) % 5) * 0.075;
        motion.entranceSec = Math.round(motion.entranceSec * pace * 100) / 100;
        motion.staggerSec = Math.round(motion.staggerSec * stagger * 1000) / 1000;
    }

    const vertical = input.aspectRatio === '9:16' || (input.aspectRatio !== '16:9' && (input.durationSec ?? 0) <= 90);
    // The mark travels with the identity so the renderer draws a channel's own label without being
    // told the project's name again, and a project that was never named still gets its platform's.
    // A mark is the channel's own label, not the video's title. A project with no name beyond its title
    // hands its title to both the corner mark and the chrome title, and the frame then says the same
    // words twice (Ali, 17 Dec). A mark that is the topic is not an identity: it is not drawn, and the
    // platform fallback is not used either, because the project does have a name - it is just the title.
    const namedMark = channelMarkText(input.channelName);
    // A mark is cut to its first words, so a long title reaches the corner as the beginning of the
    // title rather than all of it: a mark that is a prefix of the topic is the same duplicate, cut.
    const topicWords = labelWords(input.topic);
    const markWords = labelWords(namedMark);
    const repeatsTitle = Boolean(markWords) && (topicWords === markWords || topicWords.startsWith(markWords + ' '));
    const mark = namedMark ? (repeatsTitle ? null : namedMark) : PLATFORM_MARK[platform] ?? null;
    const identity: Identity = {
        version: IDENTITY_VERSION,
        brand: base.brand,
        ...(mark ? { mark: { text: mark } } : {}),
        palette: {
            ...base.palette,
            background,
            backgroundAlt: mixHex(background, accent, 0.05),
            surface,
            surfaceAlt: mixHex(surface, accent, 0.05),
            accent,
            accentDim: mixHex(accent, background, 0.78),
            accent2,
            danger,
        },
        typography: {
            profile: input.language === 'en' ? 'latin' : 'arabic',
            treatment: feel.treatment,
        },
        motion,
        layout: { ...LAYOUTS[vertical ? 'vertical' : 'landscape'] },
    };
    // The engine refuses a theme it cannot read, so a derived accent is walked toward legibility
    // here rather than failing a render later: same hue family, lighter and calmer until the
    // engine's own contrast gate accepts it.
    for (const [lift, sat] of LEGIBILITY_STEPS) {
        // The walk starts at the topic's own lightness, not at a fixed rung: starting from one
        // lightness threw away the difference between two topics and landed them on the same accent.
        const candidateAccent = hslToHex(hue, Math.max(0.35, saturation * sat), Math.min(0.9, lightness + lift));
        const candidate = identitySchema.parse({
            ...identity,
            palette: {
                ...identity.palette,
                accent: candidateAccent,
                accentDim: mixHex(candidateAccent, background, 0.78),
            },
        });
        if (themePasses(candidate)) return candidate;
    }
    // Nothing in that family is legible on this ground: keep the reference palette rather than ship
    // a video the engine would refuse to draw.
    return identitySchema.parse({
        ...identity,
        palette: {
            ...base.palette,
            background,
            backgroundAlt: mixHex(background, base.palette.accent, 0.05),
            surface,
        },
    });
};

/**
 * Lightness and saturation multipliers walked until the engine's own contrast gate accepts the
 * accent. The walk has to reach far enough for every family: a blue accent at 0.62 lightness still
 * failed on the dark ground, so Facebook fell all the way back to the reference green and lost its
 * identity. These rungs keep climbing until a family passes.
 */
const LEGIBILITY_STEPS: Array<[number, number]> = [
    [0, 1],
    [0.04, 1],
    [0.08, 0.97],
    [0.12, 0.93],
    [0.16, 0.88],
    [0.2, 0.83],
    [0.24, 0.78],
    [0.28, 0.73],
];

const themePasses = (identity: Identity): boolean => {
    try {
        deriveTheme(themeFromIdentity(identity));
        return true;
    } catch {
        return false;
    }
};


/**
 * The display family a stored typeface choice draws with.
 *
 * It lives here, in an engine file both repositories carry, rather than beside the API's list of
 * choices: the worker draws the document and must resolve the same family without reaching for
 * anything the API owns. Null and 'default' are today's face.
 */
export const typefaceFamily = (typeface?: string | null): 'Noto Sans Arabic' | 'Tajawal' =>
    typeface === 'tajawal' ? 'Tajawal' : 'Noto Sans Arabic';

/**
 * The scene theme a project's identity implies.
 *
 * The scenes engine draws every colour from theme tokens, so this is the seam where a project's own
 * palette reaches the pixels. The palette is always derived; the display face is the one thing a
 * person chooses, and it can only be a family the engine embeds, so a choice can never fall back to
 * whatever fontconfig substitutes. Null or 'default' keeps today's face.
 */
export const themeFromIdentity = (
    identity: Identity,
    name?: string,
    preset?: 'paper',
    typeface?: string | null
): ThemeTokens => ({
    ...(preset ? { preset } : {}),
    name: (name ?? `derived-${identity.brand}`).slice(0, 40),
    background: identity.palette.background,
    surface: identity.palette.surface,
    surfaceRaised: identity.palette.surfaceAlt,
    accent: identity.palette.accent,
    warning: identity.palette.accent2,
    danger: identity.palette.danger,
    text: identity.palette.text,
    textMuted: identity.palette.muted,
    displayFont: typefaceFamily(typeface),
    monoFont: 'DejaVu Sans Mono',
    printFont: 'Amiri',
    typeFont: 'Kawkab Mono',
});

/** A stored identity when the project has one, otherwise the derived default for that project. */

/**
 * A ground the render can see.
 *
 * ffmpeg's blackdetect calls a picture black when its pixels sit under 0.10 of the pixel range, and
 * the render validator refuses a film that spends more than 35% of its length there. A drawn scene
 * stands on the film's own ground, so a project whose palette ground is near-black turns every drawn
 * scene into a black frame: the pyramids film's #1B0B0D measures 0.063, ten of its fifteen scenes are
 * drawn, and the render was refused on 25 Dec at 26.167s against a 25.34s limit.
 *
 * So a render identity carries no ground below GROUND_LUMA_FLOOR. The hue is kept - the lift is a mix
 * towards white - and the palette's own surfaces rise with it by the same amount, so the film keeps
 * one ground rather than a light panel sitting on a dark page. A palette already above the floor is
 * returned untouched, and no other role moves: text, muted and accent already clear their targets on
 * the lifted ground.
 */
export const GROUND_LUMA_FLOOR = 0.18;

/** The pixel luma ffmpeg measures, on the 0-1 scale its black threshold is stated in. */
const pixelLuma = (hex: string): number => {
    const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
};

const liftGround = <
    P extends { background: string; backgroundAlt: string; surface: string; surfaceAlt: string; accent: string }
>(
    palette: P
): P => {
    if (pixelLuma(palette.background) >= GROUND_LUMA_FLOOR) return palette;
    let step = 0;
    let background = palette.background;
    while (step < 20 && pixelLuma(background) < GROUND_LUMA_FLOOR) {
        step += 1;
        background = mix(palette.background, '#ffffff', step * 0.03);
    }
    const share = step * 0.03;
    // The accent keeps its hue and only moves as far as the contrast target needs: a lifted ground
    // costs #DE5757 its 4.5:1, and an accent that reads as a smear is worse than a bright one.
    const accent = ensureContrast(palette.accent, background, 4.5);
    return {
        ...palette,
        background,
        backgroundAlt: mix(palette.backgroundAlt, '#ffffff', share),
        surface: mix(palette.surface, '#ffffff', share),
        surfaceAlt: mix(palette.surfaceAlt, '#ffffff', share),
        accent,
    };
};

export const identityForProject = (project: {
    platform?: string | null;
    topic?: string | null;
    title?: string | null;
    channelName?: string | null;
    durationSeconds?: number | null;
    language?: string | null;
    aspectRatio?: string | null;
    identity?: unknown;
}): Identity => {
    const stored = parseIdentity(project.identity);
    if (stored.success) {
        const grounded = { ...stored.data, palette: liftGround(stored.data.palette) };
        if (stored.data.mark?.text) return grounded;
        // An identity stored before marks existed: derive the mark now rather than render a frame
        // with no channel on it, and rather than rewriting anybody's stored identity to add one.
        const mark = channelMarkFor({
            channelName: project.channelName ?? project.title ?? null,
            platform: project.platform ?? null,
        });
        return mark ? { ...grounded, mark: { text: mark } } : grounded;
    }
    return deriveProjectIdentity({
        platform: project.platform ?? 'youtube',
        topic: project.topic ?? null,
        channelName: project.channelName ?? project.title ?? null,
        durationSec: project.durationSeconds ?? null,
        language: project.language ?? null,
        aspectRatio: project.aspectRatio ?? null,
    });
};

/** Validates user-edited identity JSON; returns the parsed identity or the Zod error. */
export const parseIdentity = (value: unknown) => identitySchema.safeParse(value);
