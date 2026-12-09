import type { ScenesProject } from './scenes.schema';

/**
 * The opening a channel gets.
 *
 * Every other engine draws a branded opening before the first scene: a quiet stamp of the channel's
 * own name, a title slammed in, or a plain card. The scenes engine opened straight onto scene one,
 * so a hybrid video - the style a documentary channel actually wants - was the only one with no
 * opening at all.
 *
 * The opening is drawn by the document itself, not by a separate video: the overlay covers the frame
 * for its first seconds and the scenes are shifted behind it, so the file is one continuous render
 * and the narration starts after the card, exactly as it does in the motion engine.
 */
export const OPENING_STYLES = ['card', 'stamp', 'slam'] as const;
export type SceneOpeningStyle = (typeof OPENING_STYLES)[number];

/** Long enough to read a name and a title, short enough that nobody waits for the video. */
export const OPENING_SECONDS = 2.4;

export interface SceneOpening {
    /** The channel's own name: what the viewer is watching. */
    brand: string;
    /** What this episode is about. */
    title: string;
    style: SceneOpeningStyle;
    sec: number;
}

/**
 * Which opening a platform gets.
 *
 * A documentary channel opens on a stamp: its name lands and holds. A short-form feed opens on a
 * slam, because the first frame is the only frame it is guaranteed. Everything else keeps the card.
 */
export const openingStyleFor = (platform?: string | null): SceneOpeningStyle => {
    const p = String(platform ?? '').toLowerCase();
    if (p === 'tiktok' || p === 'instagram' || p === 'reels' || p === 'shorts') return 'slam';
    if (p === 'youtube' || p === 'documentary' || p === 'facebook') return 'stamp';
    return 'card';
};

/** The opening this project's identity asks for, or undefined when there is no name to draw. */
export const openingFor = (input: {
    brand?: string | null;
    title?: string | null;
    platform?: string | null;
    style?: string | null;
}): SceneOpening | undefined => {
    const brand = String(input.brand ?? '').trim().slice(0, 80);
    const title = String(input.title ?? '').trim().slice(0, 120);
    if (!brand && !title) return undefined;
    const style = OPENING_STYLES.includes(input.style as SceneOpeningStyle)
        ? (input.style as SceneOpeningStyle)
        : openingStyleFor(input.platform);
    return { brand: brand || title, title, style, sec: OPENING_SECONDS };
};

/**
 * The plan moved back by the opening.
 *
 * Every scene, every word and every component cue shifts by the same amount, so the picture and the
 * captions stay in step with each other and with a narration that starts after the card. A plan that
 * is not shifted would show scene one underneath the opening and lose its first 2.4 seconds.
 */
export const withOpening = (project: ScenesProject, sec: number): ScenesProject => {
    if (!(sec > 0)) return project;
    const shift = (value: number) => Math.round((value + sec) * 1000) / 1000;
    const scenes = project.scenes.map((scene) => ({
        ...scene,
        start: shift(scene.start),
        end: shift(scene.end),
        words: (scene.words ?? []).map((word) => [word[0], shift(Number(word[1])), shift(Number(word[2]))] as typeof word),
        ...(scene.components
            ? {
                  components: scene.components.map((component) =>
                      'cue' in component && typeof (component as { cue?: unknown }).cue === 'number'
                          ? { ...component, cue: shift((component as { cue: number }).cue) }
                          : component
                  ),
              }
            : {}),
    }));
    return { ...project, scenes };
};
