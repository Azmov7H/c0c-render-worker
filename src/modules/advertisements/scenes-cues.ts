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
