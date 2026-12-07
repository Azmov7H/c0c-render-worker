import { renderScenesHtml } from './scenes-engine';
import { validateScenesProject, type ScenesProject } from './scenes.schema';

/**
 * The thumbnail card: the video's own topic, big, over the best photo the video already uses.
 *
 * It is drawn by the scenes engine as one still, so the card and the video share fonts, theme and
 * the source line under a stock photo. No provider is called and nothing is generated: the title is
 * the project's topic and the picture is one the render already resolved. A render with no photo
 * gets no card, and the caller keeps whatever thumbnail it already had.
 */
export const CARD_WIDTH = 1280;
export const CARD_HEIGHT = 720;
/** Late enough that every word of the kinetic title has finished animating in. */
export const CARD_SEEK_SEC = 3;

const MAX_WORDS = 5;
const MAX_WORD_CHARS = 24;

/** The title words: the topic, trimmed to what the kinetic component can show on one row. */
export const cardWords = (topic: string): string[] =>
    topic
        .replace(/\s+/g, ' ')
        .trim()
        .split(' ')
        .filter(Boolean)
        .slice(0, MAX_WORDS)
        .map((word) => word.slice(0, MAX_WORD_CHARS));

export interface CardInput {
    plan: ScenesProject;
    /** The photographs the job carries, by backdrop query. */
    backdrops: Readonly<Record<string, string>> | undefined;
}

/** The card's one-scene project, or null when there is no photo or no usable topic. */
export const buildCardProject = ({ plan, backdrops }: CardInput): { project: ScenesProject; images: Record<string, string> } | null => {
    const words = cardWords(plan.topic);
    if (words.length === 0) return null;
    // The first scene whose backdrop resolved to a photo: its credit travels with it.
    const source = plan.scenes.find((scene) => scene.backdrop?.query && backdrops?.[scene.backdrop.query]);
    const url = source?.backdrop?.query ? backdrops?.[source.backdrop.query] : undefined;
    if (!source || !url) return null;
    const candidate = {
        ...plan,
        scenes: [
            {
                id: 'card',
                section: source.section,
                start: 0,
                end: 4,
                narration: words.join(' '),
                words: words.map((word, index) => [word, 0.1 + index * 0.12, 0.3 + index * 0.12]),
                components: [
                    {
                        kind: 'kinetic',
                        props: {
                            words: words.map((text, index) => ({ text, at: index, ...(index === 0 ? { accent: true } : {}) })),
                            size: 130,
                        },
                    },
                ],
                backdrop: { query: 'card', dim: 0.75, ...(source.backdrop?.credit ? { credit: source.backdrop.credit } : {}) },
            },
        ],
    };
    const validated = validateScenesProject(candidate);
    return validated.ok ? { project: validated.project, images: { card: url } } : null;
};

/**
 * The frame's chrome is built for a playing video: a scene counter, the topic repeated in the head,
 * a section label, the narration in captions and a progress bar. On a still they repeat the title
 * and read as a paused video, so the card keeps the photo, the title and the source line only.
 */
const CARD_CHROME_CSS = `<style>
.head,.sect,.caps,.prog{display:none!important}
.credit{bottom:26px!important;font-size:20px!important}
.kw{text-shadow:0 2px 20px rgba(0,0,0,.6)}
</style>`;

/** The HTML the worker screenshots at CARD_SEEK_SEC, or null when no card can be built. */
export const cardHtml = (input: CardInput): string | null => {
    const card = buildCardProject(input);
    if (!card) return null;
    const html = renderScenesHtml(card.project, { width: CARD_WIDTH, height: CARD_HEIGHT, images: card.images });
    return html.replace('</head>', `${CARD_CHROME_CSS}</head>`);
};
