/**
 * The sounds a scenes video carries under the narration.
 *
 * A cue is not placed on a narration word, it is placed on the thing the viewer can see: the tick
 * under a character as it is typed, the feed under a line as it prints, the thunk under a stamp as
 * it lands. Each of those moments is already computed by the component that draws it, so the cue
 * times here are derived from the same numbers rather than guessed from the words. That is the
 * whole point of this module: if a cue ever drifts from the picture, the number to fix is here and
 * it is the same number the picture uses.
 */

export type CueKind = 'key' | 'feed' | 'thunk' | 'blip';

export interface CueEvent {
    /** Seconds from the start of the scene. */
    at: number;
    kind: CueKind;
    /** Linear gain, 0..1, before the mix. */
    gain: number;
}

/** The shape of a scene this module needs. Structural on purpose: the planner's type is wider. */
export interface CueScene {
    start: number;
    end: number;
    words: Array<[string, number, number]>;
    components: Array<{ kind: string; props: Record<string, any> }>;
}

/** How long a command takes to type itself, in seconds. Matches the terminal component. */
export const TYPING_SECONDS = 0.78;
/** How long after its word a failing line is visibly marked. Matches the code-error component. */
export const MARK_DELAY = 0.12;

/** Word-index to seconds, the same lookup the engine's ctx.T does. */
const clock = (scene: CueScene) => (i: number) => {
    const w = scene.words[Math.min(i, scene.words.length - 1)];
    return (w ? w[1] : scene.end) - scene.start;
};

/**
 * A typewriter, not a machine gun.
 *
 * `keys` fires every 42 ms, which is right for a command that types itself in under a second. A
 * quote on paper types for as long as the narration takes to say it, so the same rate would read as
 * a rattle; this spreads at most two dozen strokes across the window instead, one per character
 * where the window is short.
 */
const typedKeys = (from: number, to: number, gain: number): CueEvent[] => {
    const span = Math.max(to - from, 0.3);
    const strokes = Math.max(2, Math.min(24, Math.round(span / 0.06)));
    const step = span / strokes;
    const out: CueEvent[] = [];
    for (let i = 0; i < strokes; i += 1) out.push({ at: from + i * step, kind: 'key', gain });
    return out;
};

const keys = (from: number, to: number, gain: number): CueEvent[] => {
    const out: CueEvent[] = [];
    for (let t = from; t < to; t += 0.042) out.push({ at: t, kind: 'key', gain });
    return out;
};

/** Every cue a scene asks for, in time order. */
export function cueEventsForScene(scene: CueScene): CueEvent[] {
    const T = clock(scene);
    const out: CueEvent[] = [];
    for (const c of scene.components) {
        const p = c.props || {};
        if (c.kind === 'terminal') {
            const t0 = T(p.at ?? 0);
            out.push(...keys(t0, t0 + TYPING_SECONDS, 0.5));
            const lines = (p.output || []) as string[];
            lines.forEach((_line, i) => out.push({ at: Math.max(T((p.at ?? 0) + 1 + i), t0 + 0.85 + i * 0.1), kind: 'feed', gain: 0.7 }));
            if (p.note) {
                const first = out.find((e) => e.kind === 'feed');
                const last = out.filter((e) => e.kind === 'feed').pop();
                const at = Math.max(T((p.at ?? 0) + 1 + lines.length), (last ? last.at : first ? first.at : t0) + 0.35);
                out.push({ at, kind: 'blip', gain: 0.5 });
            }
        } else if (c.kind === 'paper') {
            // The sheet types itself between these two words, and the component holds a floor of
            // 0.8 s so a two-word gap still reads as typing. The strokes follow the same window.
            const t0 = T(p.at ?? 0);
            const t1 = Math.max(T(p.typeTo ?? 0), t0 + 0.8);
            out.push(...typedKeys(t0, t1, 0.5));
        } else if (c.kind === 'codeerror') {
            out.push(...keys(T(p.typeFrom ?? 0), T(p.typeTo ?? 0), 0.45));
            out.push({ at: T(p.at ?? 0) + MARK_DELAY, kind: 'thunk', gain: 1 });
        } else if (c.kind === 'receipt') {
            const items = (p.items || []) as unknown[];
            items.forEach((_it, i) => out.push({ at: T((p.at ?? 0) + i), kind: 'feed', gain: 0.6 }));
            if (p.total) out.push({ at: T((p.at ?? 0) + items.length), kind: 'feed', gain: 0.6 });
        } else if (c.kind === 'stamp' || (c.kind === 'newspaper' && p.stamp)) {
            // The impact lands on the same beat as the stamp's own overshoot, which settles at
            // word + 0.12 in the stamp component.
            out.push({ at: T((p.stampAt ?? p.at) ?? 0) + MARK_DELAY, kind: 'thunk', gain: 0.85 });
        }
    }
    return out.sort((a, b) => a.at - b.at);
}

/**
 * The cue voices, synthesized here rather than loaded: the pack has to work on a free tier with no
 * sample library and no third-party audio, so each voice is a few hundred lines of maths.
 *
 * - key: a 10ms high-passed noise burst, which is what a key actually sounds like close up.
 * - feed: 180ms of filtered noise with a low body, the paper moving under the head.
 * - thunk: an 88Hz body with a 132Hz partial and a noise click, the weight of a stamp or a failure.
 * - blip: a short sine that confirms a finished line.
 *
 * The noise is seeded, so a given cue pack renders to the same bytes every time and a test can hold
 * the track to a measurement instead of a listen.
 */
const NOISE_SEED = 0x9e3779b9;

export function renderCueTrack(events: CueEvent[], seconds: number, sampleRate = 44100): Buffer {
    const total = Math.max(1, Math.ceil(seconds * sampleRate));
    const mix = new Float32Array(total);
    let seed = NOISE_SEED;
    const noise = () => {
        // xorshift32: deterministic, cheap, and good enough to read as noise.
        seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; seed |= 0;
        return (seed % 20001) / 10000 - 1;
    };
    const put = (at: number, samples: Float32Array) => {
        const start = Math.round(at * sampleRate);
        for (let i = 0; i < samples.length; i += 1) {
            const j = start + i;
            if (j >= 0 && j < total) mix[j] += samples[i];
        }
    };
    for (const e of events) {
        if (e.kind === 'key') {
            const n = Math.round(0.010 * sampleRate); const s = new Float32Array(n);
            let prev = 0;
            for (let i = 0; i < n; i += 1) { const x = noise(); s[i] = (x - prev) * e.gain * Math.exp(-260 * i / sampleRate); prev = x; }
            put(e.at, s);
        } else if (e.kind === 'feed') {
            const n = Math.round(0.18 * sampleRate); const s = new Float32Array(n);
            let lp = 0;
            for (let i = 0; i < n; i += 1) {
                const env = Math.sin((Math.PI * i) / n);
                lp = 0.15 * noise() + 0.85 * lp;
                s[i] = (lp * 0.8 + Math.sin((2 * Math.PI * 118 * i) / sampleRate) * 0.35) * e.gain * 0.55 * env;
            }
            put(e.at, s);
        } else if (e.kind === 'thunk') {
            const n = Math.round(0.42 * sampleRate); const s = new Float32Array(n);
            for (let i = 0; i < n; i += 1) {
                const env = Math.exp((-7.5 * i) / sampleRate);
                const body = Math.sin((2 * Math.PI * 88 * i) / sampleRate) + 0.4 * Math.sin((2 * Math.PI * 132 * i) / sampleRate);
                const click = noise() * Math.exp((-260 * i) / sampleRate) * 0.5;
                s[i] = (body * 0.42 + click) * e.gain * env;
            }
            put(e.at, s);
        } else {
            const n = Math.round(0.12 * sampleRate); const s = new Float32Array(n);
            for (let i = 0; i < n; i += 1) s[i] = e.gain * Math.sin((2 * Math.PI * 660 * i) / sampleRate) * Math.exp((-18 * i) / sampleRate) * 0.35;
            put(e.at, s);
        }
    }
    let peak = 0;
    for (let i = 0; i < total; i += 1) peak = Math.max(peak, Math.abs(mix[i]));
    const scale = peak > 0 ? 0.72 / peak : 1;
    const data = Buffer.alloc(total * 2);
    for (let i = 0; i < total; i += 1) {
        const v = Math.max(-1, Math.min(1, mix[i] * scale));
        data.writeInt16LE(Math.round(v * 32767), i * 2);
    }
    const head = Buffer.alloc(44);
    head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVE', 8);
    head.write('fmt ', 12); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
    head.writeUInt32LE(sampleRate, 24); head.writeUInt32LE(sampleRate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34);
    head.write('data', 36); head.writeUInt32LE(data.length, 40);
    return Buffer.concat([head, data]);
}

/** Cues sit under the speech at a fixed low level: they mark what the eye sees, they do not compete. */
export const CUE_MIX_VOLUME = 0.35;

interface CueProject {
    scenes?: CueScene[];
}

/** Every cue in a whole project, with each scene's own cues shifted onto the project's clock. */
export function cueEventsForProject(project: unknown): CueEvent[] {
    const scenes = (((project as CueProject | null)?.scenes) ?? []) as CueScene[];
    const out: CueEvent[] = [];
    for (const scene of scenes) {
        if (!scene || !Array.isArray(scene.words) || !Array.isArray(scene.components)) continue;
        for (const e of cueEventsForScene(scene)) out.push({ ...e, at: (scene.start || 0) + e.at });
    }
    return out.sort((a, b) => a.at - b.at);
}

/**
 * Write the project's cue track next to the render and hand back its path, or null when the project
 * asks for no cues at all. Null matters: a silent project must not add an empty audio input to the
 * mix, because an input with nothing in it is a way to end up with a silent render.
 */
export async function writeCueTrack(
    project: unknown,
    directory: string,
    sampleRate = 44100
): Promise<string | null> {
    const events = cueEventsForProject(project);
    if (!events.length) return null;
    const scenes = (((project as CueProject | null)?.scenes) ?? []) as CueScene[];
    const duration = scenes.reduce((end, scene) => Math.max(end, scene.end || 0), 0);
    const track = renderCueTrack(events, Math.max(duration, events[events.length - 1].at + 0.5), sampleRate);
    const { writeFile } = await import('node:fs/promises');
    const { join } = await import('node:path');
    const path = join(directory, 'scenes-cues.wav');
    await writeFile(path, track);
    return path;
}
