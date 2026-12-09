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
    /**
     * The channel's own name: what the viewer is watching.
     *
     * The channel, never the project title. The title is what this episode is about, and a card that
     * prints the project title twice - once as the channel and once as the episode - says nothing.
     */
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

/** Two strings that read the same on screen: same letters, whatever the diacritics or spacing. */
const sameOnScreen = (a: string, b: string): boolean => {
    const norm = (value: string) =>
        value
            .normalize('NFKD')
            .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/gu, '')
            .replace(/[^\p{L}\p{N}]+/gu, '')
            .toLowerCase();
    return norm(a) === norm(b) && norm(a).length > 0;
};

/**
 * The opening this project asks for, or undefined when there is nothing to draw.
 *
 * `channel` is the channel identity - the stored brand of the project's identity, not its title. A
 * project with no channel name gets a card with the episode title alone, which is honest; it never
 * gets its own project title printed twice.
 */
export const openingFor = (input: {
    channel?: string | null;
    title?: string | null;
    platform?: string | null;
    style?: string | null;
}): SceneOpening | undefined => {
    const brand = String(input.channel ?? '').trim().slice(0, 80);
    const rawTitle = String(input.title ?? '').trim().slice(0, 120);
    // The second line is the episode. When it would read as the first line again, it is dropped
    // rather than repeated: a card that repeats itself is worse than a card with one line.
    const title = brand && sameOnScreen(brand, rawTitle) ? '' : rawTitle;
    if (!brand && !title) return undefined;
    const style = OPENING_STYLES.includes(input.style as SceneOpeningStyle)
        ? (input.style as SceneOpeningStyle)
        : openingStyleFor(input.platform);
    // One line is the floor: with no channel name the episode title takes the card alone, and it is
    // never printed a second time underneath itself.
    return { brand: brand || title, title: brand ? title : '', style, sec: OPENING_SECONDS };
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
