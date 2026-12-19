import { execFileSync } from 'child_process';
import { z } from 'zod/v3';

/**
 * The scene theme layer: identity tokens in, CSS variables out.
 *
 * The engine and the stylesheet hold no colour literal, so every colour a scene draws comes from a
 * variable defined here. That is what lets one engine render in a channel's own identity, in an
 * identity derived from its dominant colour, or in the built-in one without a second code path.
 *
 * Ported from the design prototype's theme.mjs, which is the reference for the contract: the token
 * names, the derived variable names, the legibility targets and the resolution order all match it.
 */

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'use #rrggbb');

export const themeTokensSchema = z.object({
    name: z.string().min(1).max(40),
    background: hex,
    surface: hex,
    surfaceRaised: hex,
    accent: hex,
    accentSoft: hex.optional(),
    positive: hex.optional(),
    warning: hex,
    danger: hex,
    text: hex,
    textMuted: hex,
    displayFont: z.string().min(1).max(60),
    monoFont: z.string().min(1).max(60),
    /** The print face: paper, headline and receipt scenes. Optional so stored themes keep working. */
    printFont: z.string().min(1).max(60).optional(),
    /** The typewriter face: quote scenes typed on paper. */
    typeFont: z.string().min(1).max(60).optional(),
    /** A named preset the project may select instead of carrying a palette of its own. */
    preset: z.enum(['paper']).optional(),
    logo: z
        .string()
        .max(200000)
        .regex(/^(data:image\/(png|svg\+xml|jpeg|webp);base64,|https:\/\/)/, 'logo must be a data URI or https URL')
        .optional(),
});

export type ThemeTokens = z.infer<typeof themeTokensSchema>;
export type ThemeMode = 'dark' | 'light';

/**
 * A highlighter is a bright ink, not a surface tint. `accentSoft` is already the query background on
 * every theme, so borrowing it painted a near-background smudge under the type everywhere except the
 * paper preset, which happens to override it. This derives the stroke from the accent's own hue and
 * lifts its lightness until it is unmistakably a highlight, and returns the ink that reads on it.
 */
const markerTint = (accent: string): string => {
    const [hue, sat] = toHsl(accent);
    let lightness = 0.62;
    let out = fromHsl(hue, Math.max(0.7, sat), lightness);
    while (lum(out) < 0.42 && lightness < 0.92) {
        lightness += 0.04;
        out = fromHsl(hue, Math.max(0.7, sat), lightness);
    }
    return out;
};

const toRgb = (h: string): number[] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const toHex = (c: number[]): string =>
    '#' + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
const lum = (h: string): number => {
    const [r, g, b] = toRgb(h).map((value) => {
        const v = value / 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

export const contrast = (a: string, b: string): number => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
};

/** t = 0 is `a`, t = 1 is `b`. */
export const mix = (a: string, b: string, t: number): string =>
    toHex(toRgb(a).map((v, i) => v * (1 - t) + toRgb(b)[i] * t));

const toHsl = (h: string): [number, number, number] => {
    const [r, g, b] = toRgb(h).map((v) => v / 255);
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    let H = 0;
    let S = 0;
    const L = (mx + mn) / 2;
    const d = mx - mn;
    if (d) {
        S = d / (1 - Math.abs(2 * L - 1));
        H = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
        H = (H * 60 + 360) % 360;
    }
    return [H, S, L];
};

const fromHsl = (H: number, S: number, L: number): string => {
    const c = (1 - Math.abs(2 * L - 1)) * S;
    const x = c * (1 - Math.abs(((H / 60) % 2) - 1));
    const m = L - c / 2;
    const [r, g, b] =
        H < 60 ? [c, x, 0] : H < 120 ? [x, c, 0] : H < 180 ? [0, c, x] : H < 240 ? [0, x, c] : H < 300 ? [x, 0, c] : [c, 0, x];
    return toHex([(r + m) * 255, (g + m) * 255, (b + m) * 255]);
};

/** Move lightness away from the ground until the colour reads on it, keeping hue and saturation. */
export const ensureContrast = (color: string, ground: string, min = 4.5): string => {
    if (contrast(color, ground) >= min) return color;
    const [H, S, L] = toHsl(color);
    const dir = lum(ground) > 0.4 ? -1 : 1;
    for (let l = L; l >= 0 && l <= 1; l += dir * 0.01) {
        const c = fromHsl(H, S, l);
        if (contrast(c, ground) >= min) return c;
    }
    return dir > 0 ? '#ffffff' : '#000000';
};

const bestOn = (bg: string): string => (contrast('#ffffff', bg) >= contrast('#000000', bg) ? mix('#ffffff', bg, 0.04) : mix('#000000', bg, 0.04));

export const isLight = (tokens: Pick<ThemeTokens, 'background'>): boolean => lum(tokens.background) > 0.4;

export interface ThemeCheck {
    name: string;
    ratio: number;
    min: number;
    ok: boolean;
}

export interface DerivedTheme {
    vars: Record<string, string>;
    checks: ThemeCheck[];
    logo: string | null;
    fonts: string[];
    name: string;
    light: boolean;
}

/**
 * The paper preset: the cream card the dev-explainer reference lives on.
 *
 * The reference's own yellow (#FFC400) is the marker, not the accent: as a fill it measures 1.42 on
 * this cream and the legibility gate refuses it. The accent is an amber that passes the gate with
 * margin (#8A5E00, 5.06 on #F6F1E4), and the bright yellow rides on `accentSoft`, which is what the
 * marker stroke paints with, so the marker still lands at reference brightness under dark type.
 * Fonts are named only from the families render-font-assets.ts embeds; a family it does not embed
 * falls back to Noto Sans Arabic silently and no test would say why.
 */
export const SCENE_THEME_PRESETS: Record<'paper', ThemeTokens> = {
    paper: {
        name: 'paper',
        preset: 'paper',
        background: '#F6F1E4',
        surface: '#EFE7D5',
        surfaceRaised: '#FBF7EC',
        accent: '#8A5E00',
        accentSoft: '#FFC400',
        warning: '#B4690E',
        danger: '#A33A2E',
        text: '#1F1B14',
        textMuted: '#6E6555',
        displayFont: 'Amiri',
        printFont: 'Amiri',
        monoFont: 'DejaVu Sans Mono',
        typeFont: 'Kawkab Mono',
    },
};

/**
 * A theme that names a preset takes the preset's palette and fonts, and keeps only what is the
 * project's own: its name and its logo. Everything downstream (the engine, the preview, the worker)
 * resolves the preset through `deriveTheme`, so a project cannot end up with a preset it did not
 * actually draw.
 */
export const applyThemePreset = (input: ThemeTokens): ThemeTokens => {
    const preset = (input as { preset?: string }).preset;
    if (!preset) return input;
    const tokens = SCENE_THEME_PRESETS[preset as 'paper'];
    if (!tokens) return input;
    return { ...tokens, name: input.name, ...(input.logo ? { logo: input.logo } : {}) };
};

/**
 * A dark ground is neutral, whatever the channel's palette says.
 *
 * The spec: one ground per film, luma 8-20 for a dark channel, and never a tinted ground. The sky
 * film ran on #1A0D0B - the channel's own warm near-black - and the spec's check read that warmth as
 * a second ground next to the photographs. The tint is removed here, where the theme is derived, so
 * every dark film gets the same neutral value and a light channel keeps its own ground.
 */
const neutralDark = (hex: string): string => {
    const value = hex.replace('#', '');
    if (value.length !== 6) return hex;
    const r = parseInt(value.slice(0, 2), 16);
    const g = parseInt(value.slice(2, 4), 16);
    const b = parseInt(value.slice(4, 6), 16);
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    if (luma >= 40) return hex;
    return '#0E0E0E';
};

export function deriveTheme(input: ThemeTokens): DerivedTheme {
    const t = themeTokensSchema.parse(applyThemePreset(input));
    const bg = neutralDark(t.background);
    const sf = t.surface;
    const pos = t.positive || t.accent;
    const posText = ensureContrast(pos, bg);
    const accentText = ensureContrast(t.accent, bg);
    const warnText = ensureContrast(t.warning, sf);
    const badText = ensureContrast(t.danger, sf);
    const [ah] = toHsl(t.accent);
    const light = isLight(t);
    const kw = ensureContrast(fromHsl((ah + 160) % 360, 0.62, light ? 0.38 : 0.72), sf);
    // The caption band is a pill over the picture. On a dark theme it is a dark translucent slab and
    // the type is the theme's text; on a light theme that same slab is the one dark object in a cream
    // frame, so the band takes the theme's own raised surface and ink instead, and the accent word
    // keeps a colour measured against that surface rather than against the page.
    const marker = markerTint(t.accent);
    const markerText = bestOn(marker);
    const capBg = light ? t.surfaceRaised : '';
    const capText = light ? ensureContrast(t.text, capBg) : '';
    // The word the narration is speaking is the most visible type on the frame, so it carries the
    // channel's accent on every theme. It used to be emitted for light themes only, and on a dark one
    // the band fell back to --warn-text: every channel's highlight came out the same green, which is
    // the one element a viewer reads first.
    const capOn = light ? ensureContrast(t.accent, capBg) : accentText;
    const vars: Record<string, string> = {
        '--cap-on': capOn,
        ...(light
            ? {
                  '--cap-bg': capBg,
                  '--cap-text': capText,
                  '--cap-shadow': `0 .12em .6em ${mix(bg, t.text, 0.18)}, inset 0 0 0 1px ${mix(capBg, t.text, 0.12)}`,
              }
            : {}),
        // The named look, if the project chose one. The engine reads it to know what it is drawing
        // (a highlighter stroke belongs to `paper`), so it travels with the palette rather than in a
        // second copy of the theme that could drift from this one.
        '--look': (t as { preset?: string }).preset ?? '',
        '--bg': bg,
        '--surface': sf,
        '--surface-raised': t.surfaceRaised,
        '--accent': t.accent,
        '--accent-soft': t.accentSoft || mix(bg, t.accent, 0.14),
        '--warn': t.warning,
        '--bad': t.danger,
        '--text': t.text,
        '--muted': t.textMuted,
        '--line': mix(sf, t.text, 0.16),
        '--accent-text': accentText,
        '--marker': marker,
        '--marker-text': markerText,
        '--warn-text': warnText,
        '--bad-text': badText,
        '--pos': pos,
        '--pos-text': posText,
        '--on-pos': bestOn(pos),
        '--on-accent': bestOn(t.accent),
        '--on-bad': bestOn(t.danger),
        '--tk-kw': kw,
        '--tk-fn': accentText,
        '--tk-id': warnText,
        '--tk-pl': t.text,
        '--font-display': `'${t.displayFont}', 'Noto Sans Arabic', sans-serif`,
        '--font-mono': `'${t.monoFont}', monospace`,
        '--font-print': `'${t.printFont || t.displayFont}', 'Noto Sans Arabic', serif`,
        '--font-type': `'${t.typeFont || t.monoFont}', 'Kawkab Mono', monospace`,
    };
    // The legibility contract. Fails loudly when the theme loads, never silently inside a render.
    const checks: ThemeCheck[] = (
        [
            ['text on background', t.text, bg, 4.5],
            ['text on surface', t.text, sf, 4.5],
            ['muted on surface', t.textMuted, sf, 4.5],
            ['muted on background', t.textMuted, bg, 3],
            ['accent-text on background', accentText, bg, 4.5],
            ['marker text on marker', markerText, marker, 4.5],
            ...(light
                ? [
                      ['caption text on caption band', capText, capBg, 4.5],
                      ['caption accent on caption band', capOn, capBg, 4.5],
                  ]
                : []),
            ['accent-text on surface', accentText, sf, 4.5],
            ['warn-text on surface', warnText, sf, 4.5],
            ['bad-text on surface', badText, sf, 4.5],
            ['pos-text on background', posText, bg, 4.5],
            ['pos-text on surface', posText, sf, 4.5],
            ['on-pos on positive', vars['--on-pos'], pos, 4.5],
            ['on-accent on accent', vars['--on-accent'], t.accent, 4.5],
            ['on-bad on danger', vars['--on-bad'], t.danger, 4.5],
            ['code keyword on surface', kw, sf, 4.5],
            ['accent fill on background', t.accent, bg, 3],
            ['danger fill on background', t.danger, bg, 3],
            ['surface vs background', sf, bg, 1.0],
        ] as Array<[string, string, string, number]>
    ).map(([name, a, b, min]) => ({ name, ratio: +contrast(a, b).toFixed(2), min, ok: contrast(a, b) >= min }));
    const failed = checks.filter((c) => !c.ok);
    if (failed.length) {
        throw new Error(
            'theme "' + t.name + '" fails legibility: ' + failed.map((c) => `${c.name} ${c.ratio}<${c.min}`).join('; ')
        );
    }
    return { vars, checks, logo: t.logo || null, fonts: [t.displayFont, t.monoFont, ...(t.printFont ? [t.printFont] : []), ...(t.typeFont ? [t.typeFont] : [])], name: t.name, light };
}

export const BUILT_IN_THEME: ThemeTokens = {
    name: 'default-dark',
    background: '#07090b',
    surface: '#0f1417',
    surfaceRaised: '#161e22',
    accent: '#22e07a',
    positive: '#22e07a',
    warning: '#ffb020',
    danger: '#ff4d4f',
    text: '#eef4f1',
    textMuted: '#93a3a8',
    displayFont: 'Noto Sans Arabic',
    monoFont: 'DejaVu Sans Mono',
    printFont: 'Amiri',
    typeFont: 'Kawkab Mono',
};

export const BUILT_IN_LIGHT: ThemeTokens = {
    name: 'default-light',
    background: '#fafafa',
    surface: '#ffffff',
    surfaceRaised: '#f0f1f2',
    accent: '#0f9d58',
    positive: '#0f9d58',
    warning: '#b45309',
    danger: '#d12a2a',
    text: '#0b0f12',
    textMuted: '#5c666b',
    displayFont: 'Noto Sans Arabic',
    monoFont: 'DejaVu Sans Mono',
    printFont: 'Amiri',
    typeFont: 'Kawkab Mono',
};

export const builtIn = (mode: ThemeMode): ThemeTokens => (mode === 'light' ? BUILT_IN_LIGHT : BUILT_IN_THEME);

export const TARGETS = { text: 7, textMuted: 4.5, accent: 4.5, positive: 4.5, warning: 4.5, danger: 4.5 } as const;

const ROLE_OF_CHECK: Array<[RegExp, keyof ThemeTokens]> = [
    [/muted/, 'textMuted'],
    [/danger|bad/, 'danger'],
    [/warn/, 'warning'],
    [/pos/, 'positive'],
    [/accent/, 'accent'],
    [/^text|code/, 'text'],
];
const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));
const validHex = (s: unknown): s is string => typeof s === 'string' && /^#[0-9a-fA-F]{6}$/.test(s.trim());

export interface DerivedFromBase {
    tokens: ThemeTokens;
    derived: DerivedTheme;
    mode: ThemeMode;
    fallbackRoles: string[];
    baseUsed: boolean;
}

/**
 * One colour in (ChannelProfile.dominantColor), a whole readable token set out.
 *
 * Every role is solved against a contrast target on the surface it sits on, never a tint of the
 * base. A role that cannot reach its target falls back alone to the built-in value for the same
 * mode. This never throws and never fails a render over colour.
 */
export function deriveFromBase(
    baseColor: string | null | undefined,
    mode: ThemeMode = 'dark',
    opts: { displayFont?: string; monoFont?: string; printFont?: string; typeFont?: string; logo?: string; name?: string } = {}
): DerivedFromBase {
    const resolvedMode: ThemeMode = mode === 'light' ? 'light' : 'dark';
    const fb = builtIn(resolvedMode);
    const fallbackRoles: string[] = [];
    const dark = resolvedMode === 'dark';
    const baseOk = validHex(baseColor);
    const [bh, bs, bl] = baseOk ? toHsl(baseColor.trim()) : [0, 0, 0.5];
    // Hue only means something when the base has some colour. A near-grey base keeps a neutral
    // ground and the built-in accent role.
    const chromatic = baseOk && bs >= 0.15 && bl > 0.04 && bl < 0.985;
    const gh = chromatic ? bh : toHsl(fb.accent)[0];
    const background = dark ? fromHsl(gh, 0.14, 0.055) : fromHsl(gh, 0.18, 0.975);
    const surface = dark ? fromHsl(gh, 0.12, 0.095) : '#ffffff';
    const surfaceRaised = dark ? fromHsl(gh, 0.11, 0.15) : fromHsl(gh, 0.15, 0.945);
    const both = (c: string, min: number): string => ensureContrast(ensureContrast(c, surface, min), background, min);
    const text = both(dark ? fromHsl(gh, 0.15, 0.96) : fromHsl(gh, 0.2, 0.08), TARGETS.text);
    const textMuted = both(dark ? fromHsl(gh, 0.1, 0.68) : fromHsl(gh, 0.1, 0.38), TARGETS.textMuted);
    let accent: string;
    if (!chromatic) {
        accent = fb.accent;
        fallbackRoles.push('accent');
    } else {
        const S = clamp(bs, 0.5, 0.9);
        const L0 = dark ? 0.64 : 0.46;
        accent = ensureContrast(ensureContrast(fromHsl(bh, S, L0), surface, TARGETS.accent), background, TARGETS.accent);
    }
    // Semantic tones keep their own recognisable hue so good, bad and warn never become brand colour.
    // They do take the identity's own chroma, so a magenta channel's greens and reds belong to it
    // instead of every channel sharing one stock palette.
    const hueDist = (a: number, b: number): number => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
    const [accentHue, accentSat, accentLight] = toHsl(accent);
    const toneSat = clamp(accentSat, 0.35, 0.9);
    const toneLight = (floor: number, ceiling: number): number => clamp(accentLight, floor, ceiling);
    const positive = hueDist(accentHue, 152) < 35
        ? accent
        : both(fromHsl(152, toneSat * 0.9, dark ? toneLight(0.5, 0.66) : toneLight(0.28, 0.4)), TARGETS.positive);
    const warning = both(
        dark ? fromHsl(38, toneSat, toneLight(0.52, 0.64)) : fromHsl(32, toneSat, toneLight(0.3, 0.4)),
        TARGETS.warning
    );
    const danger = both(
        dark ? fromHsl(352, toneSat, toneLight(0.52, 0.66)) : fromHsl(0, toneSat, toneLight(0.32, 0.44)),
        TARGETS.danger
    );
    const tokens: ThemeTokens = {
        name: opts.name || `derived-${resolvedMode}${baseOk ? ' ' + baseColor.trim().toUpperCase() : ''}`,
        background,
        surface,
        surfaceRaised,
        accent,
        positive,
        warning,
        danger,
        text,
        textMuted,
        displayFont: opts.displayFont || fb.displayFont,
        monoFont: opts.monoFont || fb.monoFont,
        printFont: opts.printFont || fb.printFont,
        typeFont: opts.typeFont || fb.typeFont,
        ...(opts.logo ? { logo: opts.logo } : {}),
    };
    // Per-role safety net: a role that still fails its check is replaced by the built-in role value
    // for this mode, and the other roles stay as they are.
    for (let i = 0; i < 6; i += 1) {
        try {
            return { tokens, derived: deriveTheme(tokens), mode: resolvedMode, fallbackRoles, baseUsed: chromatic };
        } catch (error) {
            const failing = [...String((error as Error).message).matchAll(/([a-z\- ]+?) [\d.]+<[\d.]+/g)].map((m) =>
                m[1].trim().replace(/^.*?; /, '')
            );
            let changed = false;
            for (const f of failing) {
                const role = (ROLE_OF_CHECK.find(([re]) => re.test(f)) || [])[1];
                if (role && tokens[role] !== fb[role]) {
                    (tokens as Record<string, unknown>)[role] = fb[role];
                    if (!fallbackRoles.includes(role)) fallbackRoles.push(role);
                    changed = true;
                }
            }
            if (!changed) break;
        }
    }
    const lastResort: ThemeTokens = { ...fb, displayFont: tokens.displayFont, monoFont: tokens.monoFont };
    return {
        tokens: lastResort,
        derived: deriveTheme(lastResort),
        mode: resolvedMode,
        fallbackRoles: ['all (last resort)'],
        baseUsed: false,
    };
}

/** An identity that cannot be drawn is refused here, so the caller can fall to the next source. */
export function resolveTheme(input: { channelIdentity?: unknown; accountDefault?: unknown } = {}): {
    source: 'channel' | 'account' | 'built-in';
    theme: ThemeTokens;
} {
    for (const [source, cand] of [
        ['channel', input.channelIdentity],
        ['account', input.accountDefault],
    ] as Array<['channel' | 'account', unknown]>) {
        if (!cand) continue;
        const parsed = themeTokensSchema.safeParse(cand);
        if (parsed.success) return { source, theme: parsed.data };
    }
    return { source: 'built-in', theme: BUILT_IN_THEME };
}

/** The full resolution order: channel identity, derived from the dominant colour, account, built-in. */
export function resolveThemeFull(
    input: {
        channelIdentity?: unknown;
        dominantColor?: string | null;
        mode?: ThemeMode;
        accountDefault?: unknown;
        fonts?: { displayFont?: string; monoFont?: string };
    } = {}
): { source: 'channel-identity' | 'derived' | 'account' | 'built-in'; tokens: ThemeTokens; fallbackRoles?: string[] } {
    if (input.channelIdentity) {
        const parsed = themeTokensSchema.safeParse(input.channelIdentity);
        if (parsed.success) {
            try {
                deriveTheme(parsed.data);
                return { source: 'channel-identity', tokens: parsed.data };
            } catch {
                // An illegible explicit identity is never half-applied.
            }
        }
    }
    if (validHex(input.dominantColor)) {
        const derived = deriveFromBase(input.dominantColor, input.mode ?? 'dark', input.fonts);
        return { source: 'derived', tokens: derived.tokens, fallbackRoles: derived.fallbackRoles };
    }
    if (input.accountDefault) {
        const parsed = themeTokensSchema.safeParse(input.accountDefault);
        if (parsed.success) return { source: 'account', tokens: parsed.data };
    }
    return { source: 'built-in', tokens: builtIn(input.mode ?? 'dark') };
}

/** The variables the engine and stylesheet read, as one `:root` block. */
export const themeToCss = (derived: Pick<DerivedTheme, 'vars'>): string =>
    ':root{' + Object.entries(derived.vars).map(([key, value]) => `${key}:${value}`).join(';') + '}';

/**
 * Fail loudly when the worker image lacks a face the theme names. An absent `fc-match` means
 * "cannot check here", which is not the same as a missing font; the browser-side check in
 * render-fonts.ts is the gate on an image that has no fontconfig at all.
 */
export function checkFonts(fonts: readonly string[]): true {
    const missing: string[] = [];
    for (const font of new Set(fonts)) {
        let got = '';
        try {
            got = execFileSync('fc-match', ['-f', '%{family}', font], { encoding: 'utf8' });
        } catch {
            got = '';
        }
        if (!got.split(',').map((s) => s.trim().toLowerCase()).includes(font.toLowerCase())) missing.push(`${font} (fc-match gave "${got}")`);
    }
    if (missing.length) throw new Error('worker image is missing theme fonts: ' + missing.join('; '));
    return true;
}
