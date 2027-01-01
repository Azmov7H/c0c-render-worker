/**
 * The medium gate: what a scene is allowed to draw, decided from its own sentence.
 *
 * The zodiac teaser carried 25 drawn panels in 29 scenes - nine number boards, eight progress bars,
 * three bar charts, seven consecutive bars from 19s to 25s - for a crime-story film whose own script
 * never asked for a chart. The owner's words were the spec: "ده المفروض فديو تشويقي و المحتوي يكون
 * سردي مش رسوم بيانية". The planner chose drawings because nothing told it when a drawing was allowed.
 *
 * Two rules, applied to the plan every drawn film passes through:
 *
 * 1. A narrative or promo film draws only where its own sentence states a relation a drawing can carry -
 *    a number, a date, a sequence of steps, a comparison, a cause, or a mechanism. Everywhere else the
 *    scene is a picture of its subject, and the photograph the plan already resolved for it carries the
 *    frame.
 * 2. The same shape cannot repeat within `VARIETY_WINDOW` scenes unless the sentence genuinely calls for
 *    it. Seven progress bars in a row is one graphic shown seven times, whatever each bar's number is.
 *
 * Repair, never refusal. A panel the gate removes leaves the scene its photograph, its type and its
 * motion, and a scene with nothing left is repaired downstream by the words-only drawing pass. Nothing
 * here throws, and nothing here removes a scene.
 */

import { numbersInText } from './arabic-numbers';

export type SentenceRelation = 'quantity' | 'sequence' | 'comparison' | 'cause' | 'mechanism' | 'date' | null;

const SEQUENCE_CUES = ['ثم', 'بعدها', 'بعد كده', 'بعدين', 'خطوة', 'خطوات', 'أول', 'اول', 'أخير', 'اخير'];
const COMPARISON_CUES = ['مقارنة', 'مقابل', 'أكتر من', 'اكتر من', 'أقل من', 'اقل من', 'الفرق بين', 'أفضل', 'افضل', 'versus'];
const CAUSE_CUES = ['بسبب', 'أدى', 'ادى', 'نتيجة', 'نتج', 'خلى', 'خلي', 'لأن', 'عشان'];
const MECHANISM_CUES = ['بيشتغل', 'بتشتغل', 'يعني إيه', 'يعني ايه', 'آلية', 'طريقة عمل', 'بيفك', 'اتفك', 'شيفرة', 'كود'];
const DATE_CUES = ['سنة', 'عام', 'سنتي', '١٩', '١٨', '١٧', '20', '19'];

/** What relation this sentence states, if any. The gate's whole input. */
export const sentenceRelation = (text: string): SentenceRelation => {
    const line = String(text ?? '');
    const lower = line.toLowerCase();
    if (numbersInText(line).length > 0) return 'quantity';
    if (DATE_CUES.some((cue) => lower.includes(cue))) return 'date';
    if (SEQUENCE_CUES.some((cue) => lower.includes(cue))) return 'sequence';
    if (COMPARISON_CUES.some((cue) => lower.includes(cue))) return 'comparison';
    if (CAUSE_CUES.some((cue) => lower.includes(cue))) return 'cause';
    if (MECHANISM_CUES.some((cue) => lower.includes(cue))) return 'mechanism';
    return null;
};

/** The kinds that paint a drawn panel. Kept as a list so a new kind is a decision, not an accident. */
export const DRAWN_COMPONENT_KINDS = [
    'figure',
    'board',
    'bars',
    'diagram',
    'process',
    'compare',
    'flow',
    'list',
    'stat',
    'table',
    'timeline',
] as const;

/**
 * The kinds that draw a thing the sentence names, rather than a relation between things.
 *
 * The gate's relation rule was written for sentences about ideas and was applied to every sentence:
 * "الهرم لسه واقف" - the pyramid is still standing - lost its figure because the sentence "states no
 * relation a drawing carries". A sentence that names a thing has already said what the picture is: the
 * thing. Only the relational kinds need a relation to exist before they are allowed to draw.
 */
export const THING_COMPONENT_KINDS = [
    'figure',
    'paper',
    'newspaper',
    'receipt',
    'stamp',
    'list',
    'table',
    'screen',
    'terminal',
    'code',
    'tree',
    'notification',
] as const;

const drawnKinds = (scene: { components?: unknown[] }): string[] =>
    (scene.components ?? [])
        .map((component) => String((component as { kind?: unknown } | null)?.kind ?? ''))
        .filter((kind) => (DRAWN_COMPONENT_KINDS as readonly string[]).includes(kind));

/** How many scenes back a repeated shape is still a repeat. */
/**
 * Whether a pass that runs *after* the gate may put a drawing on a scene.
 *
 * The gate decides from the sentence alone; a later pass that adds a panel anyway reverses it, and
 * that is how three charts ended up on sentences with no number in them. The same answer the gate
 * would give applies: a sentence that states a relation a drawing can carry keeps its panel, and a
 * scene whose frame is a photograph carries itself, with the drawing kept as the reserve under it.
 */
export const drawingAllowedAfterGate = (narration: string, backdropQuery?: string): boolean => {
    if (sentenceRelation(narration) !== null) return true;
    const query = String(backdropQuery ?? '').trim().toLowerCase();
    return query.length > 0 && query !== '__ground__';
};

/**
 * The gate's second judgement, made where the photographs are known.
 *
 * The gate runs inside preparation, before any picture is searched for. It removes a panel from a
 * sentence that states no relation, which is right, and the frame is then a photograph - but only if
 * a photograph was actually resolved. The zodiac film lost five scenes that way: the panel went, the
 * query assigned afterwards had no picture behind it, and the renderer refused the whole film at 96%
 * with SCENE_BLANK. So the trade is decided here, after the search, against the map it produced: a
 * panel leaves only when a resolved photograph carries the frame, and it stays, named in the log, when
 * nothing does.
 */
export const gateScenesAfterPhotos = <T extends { kind?: string; scenes?: unknown[] }>(
    project: T,
    images: Record<string, string | undefined>
): { project: T; traded: string[]; kept: string[] } => {
    const traded: string[] = [];
    const kept: string[] = [];
    const scenes = (Array.isArray(project.scenes) ? project.scenes : []).map((raw) => {
        const scene = raw as {
            id?: unknown;
            narration?: string;
            backdrop?: { query?: string };
            components?: Array<{ kind?: string }>;
        };
        const components = Array.isArray(scene.components) ? scene.components : [];
        const draws = components.some((component) => DRAWN_COMPONENT_KINDS.includes(String(component?.kind) as never));
        if (!draws) return raw;
        const id = String(scene.id ?? '?');
        if (sentenceRelation(String(scene.narration ?? '')) !== null) return raw;
        const query = String(scene.backdrop?.query ?? '').trim();
        // The film's own ground is in the same map as the photographs - the engine paints it as a data
        // URI - so it must not count as a picture: trading a panel for the ground is exactly the blank
        // frame the renderer refused five times.
        const carries = Boolean(query && query.toLowerCase() !== '__ground__' && images[query]);
        if (!carries) {
            kept.push(`${id} (${query || 'no query'})`);
            return raw;
        }
        traded.push(`${id} (${query})`);
        return { ...scene, components: components.filter((component) => !DRAWN_COMPONENT_KINDS.includes(String(component?.kind) as never)) };
    });
    return { project: { ...project, scenes } as T, traded, kept };
};

export const VARIETY_WINDOW = 3;

export interface MediumGateResult<T> {
    project: T;
    /** One line per panel the gate removed, naming the scene and why. */
    dropped: string[];
}

/**
 * Apply the medium rules to a plan. Explainer films keep their drawings and only meet the variety rule.
 */
export const gateScenesMedium = <T extends { kind?: string; scenes?: unknown[] }>(
    project: T,
    kind?: string | null
): MediumGateResult<T> => {
    const effective = String(kind ?? project.kind ?? 'narrative');
    const drawsOnlyOnRelation = effective !== 'explainer';
    const dropped: string[] = [];
    const scenes = (Array.isArray(project.scenes) ? project.scenes : []) as Array<Record<string, unknown>>;
    // Which shape was drawn in which scene, so the window is counted in scenes rather than in panels.
    const recent: Array<{ index: number; kind: string }> = [];
    for (const [sceneIndex, scene] of scenes.entries()) {
        const words = Array.isArray(scene.words) ? (scene.words as unknown[]) : [];
        const text =
            words.map((word) => String((Array.isArray(word) ? word[0] : word) ?? '')).join(' ').trim() ||
            String(scene.narration ?? '');
        const relation = sentenceRelation(text);
        const kinds = drawnKinds(scene);
        const id = String(scene.id ?? '?');
        const query = String((scene.backdrop as { query?: unknown } | undefined)?.query ?? '').trim();
        const inWindow = recent.filter((entry) => entry.index > sceneIndex - VARIETY_WINDOW).map((entry) => entry.kind);
        const repeated = kinds.find((kindName) => inWindow.includes(kindName));
        const noRelation = relation === null;
        const hasPicture = Boolean(query) && query !== '__ground__';
        // A sentence that states no relation stops being a drawing - whether or not a photograph happens
        // to be there yet. "No picture available" is the reason the panel exists, not a licence to keep
        // it: the zodiac plan had photographs on four of its twenty-nine scenes, so gating on a picture
        // that already existed left twenty-five chart panels untouched and the rule could not stop the
        // deck it was written for. The scene asks for its photograph here instead, and the render's own
        // search resolves it; if nothing is found, the existing repair draws a figure so the frame is
        // never bare. A repeated shape counts against any scene, photographed or not.
        // A scene with no words of its own and no picture has nothing left once its drawing goes: the
        // press refused the whole film on exactly that - "Scene 24 (s23s24) could not be drawn: its
        // narration produced no board, and it has no background or words of its own". A repair must not
        // create a hole, so the panel is only removed when the scene can carry a frame without it.
        const subjectWords = String(text).split(/\s+/).filter((word) => word.length > 2);
        const asked = subjectWords.slice(0, 3).join(' ');
        const canCarry = hasPicture || Boolean(asked);
        // A thing the sentence names is drawable by itself; only a relational drawing needs a relation.
        const droppable = kinds.filter((kindName) => !(THING_COMPONENT_KINDS as readonly string[]).includes(kindName));
        const shouldDrop =
            canCarry && ((drawsOnlyOnRelation && noRelation && droppable.length > 0) || Boolean(repeated));
        if (shouldDrop && !hasPicture) {
            // The query the search will run, taken from the sentence's own words: what the frame is
            // about, not a shape standing in for it.
            scene.backdrop = { query: asked, dim: 0.72 };
        }
        // A panel leaves only when a picture is already in hand.
        //
        // The removal used to happen here whether or not the query had a picture behind it, and the
        // query it invents is only searched for later. When that search found nothing the scene was
        // left with no panel and no picture, and the press refused the film: the zodiac plan lost s5,
        // s9 and s19 that way - a figure dropped as a repeat, a board dropped as relational, and the
        // invented query empty. The trade was already written down, one function above: a panel leaves
        // only when a resolved photograph carries the frame (gateScenesAfterPhotos, which runs with the
        // map at render-pipeline.ts:692). It could never keep one, because this pass had already removed
        // it. So the no-picture case is left to that pass, which decides against the real map, and the
        // scene keeps its panel until a picture is actually there.
        //
        // What it costs: a repeated panel whose invented query finds nothing now stays, so a repeat can
        // survive where today it would leave a hole. A repeat beats a hole, and the trade is logged.
        if (shouldDrop && hasPicture) {
            // Only the drawn panels go. The photograph, the type and the motion stay, so the scene keeps
            // a frame; and the words-only pass downstream gives it a drawing if this was all it had.
            scene.components = (scene.components as unknown[]).filter((component) => {
                const kindName = String((component as { kind?: unknown } | null)?.kind ?? '');
                if (!(DRAWN_COMPONENT_KINDS as readonly string[]).includes(kindName)) return true;
                // A repeat goes whatever it draws; a thing that is not a repeat stays.
                return Boolean(repeated) ? kindName !== repeated : !droppable.includes(kindName);
            });
            dropped.push(
                `${id}: dropped ${kinds.join('+')} - the sentence states no relation a drawing carries${query ? `, so its photograph "${query}" carries the frame` : ''}${repeated ? `, and ${repeated} already appeared within ${VARIETY_WINDOW} scenes` : ''}`
            );
        }
        for (const kept of drawnKinds(scene)) recent.push({ index: sceneIndex, kind: kept });
    }
    return { project, dropped };
};
