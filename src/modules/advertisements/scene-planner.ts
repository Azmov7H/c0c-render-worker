import {
    ANCHOR_PROPS as ANCHOR_PROPS_FROM_SCHEMA,
    FIGURE_PART_FOOTPRINT,
    figurePartFootprint,
    sceneComponentSchema,
    figureArea,
    figurePlanErrors,
    planHoldErrors,
    sceneSchema,
    validateScene,
    type Scene,
    type SceneComponent,
} from './scenes.schema';
import type { SceneDraft } from './scene-segmenter';
import { PRINT_CAPTION_RULE } from './scene-print-rule';
import { PLANNER_VISIBLE_RULES } from './planner-rules';
import { termChipText } from './term-chip';
import { logger } from '../../shared/utils/logger';

/**
 * The planner could not run at all: no model it is allowed to use is served by the provider.
 *
 * Deliberately not degraded into kinetic scenes. A degraded scene is still a scene, and six of them
 * look exactly like a plan: that is how a retired model id reached a delivered video as text slides
 * while every layer above reported success. A pass with no usable model fails instead.
 */
/**
 * Which planner code answered a request.
 *
 * Two nights of "the fix is deployed but the behaviour did not change" is enough. The plan route
 * reports this mark beside the build sha, so a stored plan can be traced to the code that produced
 * it instead of inferred from a deployment timestamp and a hope.
 */
export const PLANNER_CODE_MARK = 'figure-growth-1';

/**
 * What the growth decided, for the last figures this instance repaired.
 *
 * The stored plan can only show the scales that came out. On 2026-12-16 four figures stayed at the
 * model's own 0.9 while three others grew in the same call, and there was no way to see the area the
 * growth computed or whether it ran at all. This is a diagnostic, not state: it is read straight back
 * out on the plan response and never stored.
 */
export const figureGrowthTrace: string[] = [];


export class PlannerModelUnavailableError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'PlannerModelUnavailableError';
    }
}

/**
 * The planner: one scene in, one validated scene out.
 *
 * The model chooses WHAT a scene shows and nothing else. It never writes HTML, never writes
 * seconds, and never sees the whole video: scenes are planned independently and in parallel, so a
 * scene that fails validation or the model's own anchor rules regenerates alone and then degrades
 * to kinetic alone. A sibling is never touched, which is what keeps one bad plan from costing a
 * whole video.
 *
 * The model is injected as `llm(messages) -> string` so this file stays pure: the caller wires it
 * to the same provider the script uses, and a test wires it to a double.
 */

/**
 * Props whose value is a word index into the scene's own words. The set lives in the schema so the
 * planner, the repair step and validation cannot disagree about which props are cues.
 */
const ANCHOR_PROPS = ANCHOR_PROPS_FROM_SCHEMA;

/** How a required anchor the model left out is derived, in word indexes from the anchor's own start. */
const ANCHOR_DERIVATION: Record<string, number | 'last'> = {
    typeTo: 3,
    zoomTo: 2,
    scanTo: 'last',
    highlightAt: 1,
};

const defOf = (schema: unknown): Record<string, unknown> =>
    ((schema as { _def?: Record<string, unknown> })?._def ?? {}) as Record<string, unknown>;

const isOptionalProp = (schema: unknown): boolean => {
    const name = defOf(schema).typeName;
    return name === 'ZodOptional' || name === 'ZodDefault';
};

/** A short human type for a prop, for the shape the prompt shows the model. */
const typeNameOf = (schema: unknown): string => {
    const def = defOf(schema);
    const name = String(def.typeName ?? '');
    switch (name) {
        case 'ZodString':
            return 'string';
        case 'ZodNumber': {
            const { min, max } = boundsOf(schema);
            if (min !== undefined && max !== undefined) return `number ${min}..${max}`;
            if (min !== undefined) return `number >= ${min}`;
            if (max !== undefined) return `number <= ${max}`;
            return 'number';
        }
        case 'ZodBoolean':
            return 'boolean';
        case 'ZodEnum':
            return `one of ${((def.values as string[]) ?? []).map((value) => `"${value}"`).join(' | ')}`;
        case 'ZodArray':
        case 'ZodTuple':
            return 'array';
        case 'ZodObject':
            return 'object';
        case 'ZodLiteral':
            return JSON.stringify(def.value);
        case 'ZodDefault':
        case 'ZodOptional':
            return typeNameOf(def.innerType);
        default:
            return name ? name.replace('Zod', '').toLowerCase() : 'value';
    }
};

const unwrap = (schema: unknown): unknown => {
    const def = defOf(schema);
    const name = String(def.typeName ?? '');
    return name === 'ZodOptional' || name === 'ZodDefault' ? unwrap(def.innerType) : schema;
};

/** The fields inside a nested object prop, so the prompt states them instead of saying "object". */
const nestedShapeOf = (schema: unknown): string | null => {
    const inner = unwrap(schema) as { shape?: Record<string, unknown> };
    if (!inner || typeof inner !== 'object' || !inner.shape) return null;
    const fields = Object.entries(inner.shape).map(([key, field]) => {
        const optional = isOptionalProp(field);
        return `${key}${optional ? '?' : ''}: ${ANCHOR_PROPS.has(key) ? 'word index' : typeNameOf(field)}`;
    });
    return `{ ${fields.join(', ')} }`;
};

/**
 * The fields inside an array-of-objects prop, so their numbers can be clamped like every other
 * number.
 *
 * The repair step clamped a prop's own numbers and one level of nested object, but not the entries
 * of an array. A figure's parts are an array, so a part at y = -40 travelled straight into the
 * schema, the whole scene was rejected, and it degraded to text: on the sky ad five of nine scenes
 * failed this way, and every one of them had chosen the right kind and then written a coordinate
 * outside the frame. Clamping is the repair; rejecting a scene over a coordinate is not.
 */
/**
 * Where a part that arrived outside the frame is allowed to go, in order. Deterministic, so the same
 * answer repairs the same way twice, and spread rather than stacked, so two parts never land on top
 * of each other. The frame is 0-100 with 50,50 at its centre.
 */
const FIGURE_PLACEMENT_CENTRES: ReadonlyArray<readonly [number, number]> = [
    [30, 30],
    [70, 32],
    [50, 68],
    [28, 70],
    [72, 70],
    [50, 50],
    [22, 50],
    [78, 50],
];

/** Two parts may touch, but a quarter of the smaller box is where a drawing stops reading as two. */
const FIGURE_PLACEMENT_MAX_OVERLAP = 0.25;

const arrayElementShapeOf = (schema: unknown): Record<string, unknown> | null => {
    const inner = unwrap(schema) as { element?: unknown; shape?: Record<string, unknown> };
    if (inner?.shape) return null;
    const def = defOf(inner);
    const element = (inner as { element?: unknown })?.element ?? def.type;
    if (!element) return null;
    const elementInner = unwrap(element) as { shape?: Record<string, unknown> };
    return elementInner?.shape ?? null;
};

const boundsOf = (schema: unknown): { min?: number; max?: number } => {
    const checks = (defOf(unwrap(schema)).checks ?? []) as { kind?: string; value?: number }[];
    const bounds: { min?: number; max?: number } = {};
    for (const check of checks) {
        if (check.kind === 'min' && typeof check.value === 'number') bounds.min = check.value;
        if (check.kind === 'max' && typeof check.value === 'number') bounds.max = check.value;
    }
    return bounds;
};

const clampToSchema = (schema: unknown, value: number): number => {
    const { min, max } = boundsOf(schema);
    let number = value;
    if (min !== undefined) number = Math.max(min, number);
    if (max !== undefined) number = Math.min(max, number);
    return number;
};

const propsShapeOf = (kind: string): Record<string, unknown> | null => {
    const option = (sceneComponentSchema.options as unknown as { shape: { kind: { value: string }; props: { shape: Record<string, unknown> } } }[]).find(
        (candidate) => candidate.shape.kind.value === kind
    );
    return option ? option.shape.props.shape : null;
};

/**
 * The prop shape of every kind, read from the schema instead of written by hand.
 *
 * Hand-written prose drifts from the schema the moment either changes, and that drift is what let
 * the model return paper without "at" and "typeTo", screen without "at" and notification without
 * "app": the prompt described the props in words while validation demanded them by name.
 */
export const componentShapePrompt = (kinds?: readonly string[]): string =>
    (
        sceneComponentSchema.options as unknown as {
            shape: {
                kind: { value: string };
                props: { shape?: Record<string, unknown>; options?: { shape: Record<string, unknown> }[] };
            };
        }[]
    )
        .filter((option) => !kinds || kinds.includes(option.shape.kind.value))
        .map((option) => {
            const kind = option.shape.kind.value;
            const describe = (shape: Record<string, unknown>) =>
                Object.entries(shape)
                    .map(([key, schema]) => {
                        const anchor = ANCHOR_PROPS.has(key);
                        const optional = isOptionalProp(schema);
                        const nested = nestedShapeOf(schema);
                        return `${key}${optional ? '?' : ''}: ${anchor ? 'word index' : nested ?? typeNameOf(schema)}`;
                    })
                    .join(', ');
            // The board is one kind with five shapes, one per relation, so its props are a union
            // rather than a single shape. Describing only the first would have printed a prompt that
            // omits four of the five, and the model would have been asked to fill props it never saw.
            const props = option.shape.props;
            if (!props.shape && props.options) {
                return `- ${kind}: ${props.options.map((variant) => `{${describe(variant.shape)}}`).join(' or ')}`;
            }
            return `- ${kind}: ${describe(props.shape ?? {})}`;
        })
        .join('\n');

/**
 * One line per component kind, used instead of the long prose catalogue when only a few kinds can
 * reach a scene. The prose teaches selection well and costs 5k characters per call; the planner is
 * charged per token on every provider, and Groq's free tier is 8k tokens a minute against a 15k
 * character prompt. A scene that can only reach six kinds does not need to read about the other
 * seventeen.
 */
const COMPACT_KIND_LINES: Record<string, string> = {
    board: 'a drawn object for a place, a date, a figure, a before/after or a cause and its effect; you name the relation and its arguments, never a component',
    figure: 'a thing composed from reusable parts (flag, person, city, atom, mushroom, reactor, planet, stars, book, pin, chart, arrow)',
    process: 'a mechanism drawn as the mechanism, for a sentence that says HOW something works (fission, explosion)',
    kinetic: 'a short punchy phrase, max 5 words; the last resort, and on this ad it draws nothing',
    term: 'the one short label the frame carries at the bottom, max 3 words',
    cta: 'the closing plate, used on the last scene of the plan',
    table: 'a dataset scanned row by row',
    tree: 'lookup by an index, a search, a sorted structure',
    code: 'a command, query or snippet the viewer should type',
    bars: 'a before/after or time comparison with real numbers',
    stat: 'one big number with its meaning',
    compare: 'two options side by side, the bad one first',
    error: 'something fails, times out or breaks',
    flow: 'a pipeline of 2 to 4 steps',
    list: 'ordered items where one matters most',
    paper: 'a line worth printing, typed onto a sheet: a quote, a rule, a promise',
    newspaper: 'the same sheet as a front page: masthead, headline, deck',
    screen: 'a screenshot inside a window, with a cursor and an optional magnifier',
    terminal: 'a command typed at a prompt and the lines it prints',
    codeerror: 'a file panel where one line throws and the error arrives under it',
    receipt: 'a shop slip, one printed line per item and a total',
    notification: 'one phone banner from one app',
    stamp: 'one word pressed onto the frame like a verdict',
};

/**
 * The kinds a scene's own sentence can reach. Everything not listed here is dropped from that
 * scene's prompt, which is where the per-call saving comes from. The board, figure and process
 * kinds are always present because they are the ones a narration usually needs, and dropping them
 * would trade a token saving for a worse plan.
 */
export const reachableKinds = (narration: string): string[] => {
    const text = String(narration || '');
    const lower = text.toLowerCase();
    const kinds = new Set<string>(['board', 'figure', 'process', 'kinetic', 'term', 'cta']);
    const has = (pattern: RegExp) => pattern.test(text) || pattern.test(lower);
    if (has(/[0-9]|%|مليون|ألف|مئة|مائة|نسبة/)) {
        kinds.add('bars'); kinds.add('stat'); kinds.add('compare');
    }
    if (has(/كود|سطر|أمر|استعلام|جدول بيانات|code|terminal|command|query|sql|api|deploy/)) {
        kinds.add('code'); kinds.add('terminal'); kinds.add('codeerror'); kinds.add('flow'); kinds.add('tree');
    }
    if (has(/صف|عمود|بيانات|جدول|dataset|table|سجلات/)) {
        kinds.add('table'); kinds.add('list');
    }
    if (has(/قال|يقول|قانون|وعد|نص|اقتباس|quote|principle/)) {
        kinds.add('paper'); kinds.add('stamp');
    }
    if (has(/أعلن|نشر|خبر|تقرير|news|headline|صدر/)) {
        kinds.add('newspaper'); kinds.add('notification');
    }
    if (has(/شاشة|واجهة|موقع|تطبيق|screen|dashboard/)) {
        kinds.add('screen'); kinds.add('notification');
    }
    if (has(/فاتورة|تكلفة|سعر|جنيه|دولار|cost|price|bill/)) {
        kinds.add('receipt');
    }
    if (has(/خطأ|فشل|error|crash|باج|bug/)) {
        kinds.add('error');
    }
    return [...kinds];
};

/** The components section of the prompt, in its compact form, for the kinds a scene can reach. */
const compactComponentsBlock = (kinds: readonly string[]): string =>
    'Components (kind: when to use). Only the kinds this scene can reach are listed; a kind that is not listed here is not available for this scene:\n' +
    kinds
        .filter((kind) => COMPACT_KIND_LINES[kind])
        .map((kind) => `- ${kind}: ${COMPACT_KIND_LINES[kind]}`)
        .join('\n');

/**
 * The prompt for one scene, carrying only the kinds its sentence can reach.
 *
 * The full prompt is 15,408 characters and about 4,800 tokens, which is why a second call inside
 * the same minute is refused on Groq's free tier. Most of that is the catalogue: the prose block is
 * 4,989 characters and the prop schema 2,738, and a scene that can reach six kinds pays for
 * seventeen it cannot use. Filtering both to the reachable set is the shrink that makes a retry fit
 * inside a minute.
 */
export const plannerPromptFor = (narration: string): string => {
    const kinds = reachableKinds(narration);
    const start = PLANNER_PROMPT.indexOf('Components (kind: when to use):');
    const end = PLANNER_PROMPT.indexOf('\nRules:');
    if (start < 0 || end < start) return PLANNER_PROMPT;
    const head = PLANNER_PROMPT.slice(0, start);
    const tail = PLANNER_PROMPT.slice(end);
    const filtered = tail.replace(componentShapePrompt(), componentShapePrompt(kinds));
    return head + compactComponentsBlock(kinds) + filtered;
};

/** The first balanced JSON object in an answer, with code fences removed. */
export const extractJsonObject = (raw: string): string | null => {
    const text = raw.replace(/```[a-zA-Z]*/g, '');
    const start = text.indexOf('{');
    if (start < 0) return null;
    let depth = 0;
    let inString = false;
    let escaped = false;
    let lastClosedComponent = -1;
    for (let index = start; index < text.length; index += 1) {
        const character = text[index];
        if (inString) {
            if (escaped) escaped = false;
            else if (character === '\\') escaped = true;
            else if (character === '"') inString = false;
            continue;
        }
        if (character === '"') inString = true;
        else if (character === '{') depth += 1;
        else if (character === '}') {
            depth -= 1;
            if (depth === 0) return text.slice(start, index + 1);
            if (depth === 1) lastClosedComponent = index;
        }
    }
    // The provider cut the answer off mid-object. Everything up to the last component that closed
    // is still a usable plan, and the missing tail is geometry the repair layer derives anyway.
    if (lastClosedComponent >= 0) return `${text.slice(start, lastClosedComponent + 1)}]}`;
    return null;
};

/** The geometry a cursor or a lens falls back to, matching what the engine draws when it is absent. */
const NESTED_DEFAULTS: Record<string, Record<string, number>> = {
    hover: { x: 0, y: 33, w: 100, h: 12 },
    lens: { x: 50, y: 50, r: 18 },
};

const clampAnchor = (value: unknown, wordCount: number): number => {
    const last = Math.max(0, wordCount - 1);
    const rounded = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : 0;
    return Math.max(0, Math.min(rounded, last));
};

/**
 * A cue the model wrote is rounded and floored but never capped. Capping it here is what hid a
 * `zoomTo: 17` in a ten word scene: the lens was moved to the last word instead of the plan being
 * rejected, so the frame kept its dimmed state and read as a dark rectangle. Out of range is the
 * planner's mistake to see, and validation says so in words it can retry with.
 */
const normalizeAnchor = (value: unknown): number => {
    const rounded = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : 0;
    return Math.max(0, rounded);
};

/**
 * The index of the word that says a number, or -1 when no word does.
 *
 * Digits arrive as Latin or Arabic-Indic depending on how the narration was written, and a number on
 * a board is usually spoken as bare digits with punctuation around it ("700", "٧٠٠،"), so the
 * comparison is on the digits alone rather than on the token.
 */
const numberWordIndex = (words: SceneDraft['words'], value: number): number => {
    const wanted = Math.abs(Math.round(value));
    for (let index = 0; index < words.length; index += 1) {
        const digits = String(words[index]?.[0] ?? '')
            .replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
            .replace(/[\u06F0-\u06F9]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
            .replace(/[^0-9]/g, '');
        if (digits && Number(digits) === wanted) return index;
    }
    return -1;
};

/**
 * Repair the mechanical slips the model makes, before validation sees them.
 *
 * A missing "at" on a paper scene, a typewriter cue left out, or kinetic words written as bare
 * indexes cost the user the whole scene, and none of them changes what the scene says: they are
 * derivable from the scene itself. Content the scene alone cannot supply (an app name, a number)
 * is still left to validation, so the retry keeps its meaning.
 */
export const repairComponents = (components: unknown, words: SceneDraft['words']): unknown => {
    if (!Array.isArray(components)) return components;
    const last = Math.max(0, words.length - 1);
    return components
        .map((component) => {
        if (!component || typeof component !== 'object') return component;
        const source = component as { kind?: string; props?: Record<string, unknown> };
        const kind = String(source.kind ?? '');
        const props: Record<string, unknown> = { ...(source.props ?? {}) };
        if (kind === 'term') {
            // The chip is one short label on the picture, and a chip that says what the caption
            // already says is the duplication the frame was cleaned of. Dropped here, before
            // validation, so the plan keeps its scene and simply carries no chip.
            // The same rule the engine draws with, not a second copy of it: a plan that keeps a
            // duplicate here would be dropped again at the frame, so it is dropped once, here.
            const caption = words.map((word) => String(word[0] ?? '')).join(' ');
            const text = termChipText(typeof props.text === 'string' ? props.text : null, caption, true);
            if (!text) return null;
            props.text = text;
        }
        if (kind === 'board' && String(props.relation ?? '') === 'quantity' && typeof props.value === 'number') {
            // A stated number belongs to the word that says it. The model's `at` is a guess about
            // pacing, and on the sky ad it put the 700 board on the scene's seventh word while the
            // narration says seven hundred four words later, and the 450 board eight words before
            // its number: the picture showed a fact the voice had not reached. Snapping the cue to
            // the word that carries the number is derivable from the scene, so it is a repair rather
            // than a retry, and a number no word says keeps the cue the model chose.
            const spokenAt = numberWordIndex(words, props.value);
            if (spokenAt >= 0) props.at = spokenAt;
        }
        if (kind === 'kinetic') {
            if (Array.isArray(props.words) && props.words.some((word) => typeof word === 'number' || typeof word === 'string')) {
                props.words = (props.words as unknown[]).slice(0, 5).map((word, index) =>
                    typeof word === 'number'
                        ? { text: String(words[clampAnchor(word, words.length)]?.[0] ?? ''), at: normalizeAnchor(word) }
                        : typeof word === 'string'
                          ? { text: word, at: clampAnchor(index, words.length) }
                          : word
                );
            } else if (!props.words && typeof props.text === 'string') {
                props.words = [{ text: props.text, at: clampAnchor(props.at, words.length), accent: props.accent !== false }];
            }
        }
        for (const [key, value] of Object.entries(props)) {
            if (ANCHOR_PROPS.has(key) && typeof value === 'number') props[key] = normalizeAnchor(value);
        }
        const shape = propsShapeOf(kind);
        for (const [key, schema] of Object.entries(shape ?? {})) {
            if (!ANCHOR_PROPS.has(key) || isOptionalProp(schema) || props[key] !== undefined) continue;
            const derivation = ANCHOR_DERIVATION[key];
            const base = clampAnchor(props.at, words.length);
            props[key] = derivation === 'last' ? last : derivation === undefined ? base : clampAnchor(base + derivation, words.length);
        }
        for (const [key, schema] of Object.entries(shape ?? {})) {
            if (typeof props[key] === 'number') props[key] = clampToSchema(schema, props[key] as number);
            const elementShape = arrayElementShapeOf(schema);
            if (elementShape && Array.isArray(props[key])) {
                props[key] = (props[key] as unknown[]).map((entry) => {
                    if (!entry || typeof entry !== 'object') return entry;
                    const copy = { ...(entry as Record<string, unknown>) };
                    for (const [field, fieldSchema] of Object.entries(elementShape)) {
                        if (typeof copy[field] === 'number') copy[field] = clampToSchema(fieldSchema, copy[field] as number);
                    }
                    return copy;
                });
            }
            const nestedShape = (unwrap(schema) as { shape?: Record<string, unknown> }).shape;
            if (nestedShape && props[key] && typeof props[key] === 'object' && !Array.isArray(props[key])) {
                const nested = { ...(props[key] as Record<string, unknown>) };
                for (const [field, fieldSchema] of Object.entries(nestedShape)) {
                    if (typeof nested[field] === 'number') nested[field] = clampToSchema(fieldSchema, nested[field] as number);
                }
                props[key] = nested;
            }
        }
        // Coordinates are 0-100 in the schema and 0-1 in most models' heads. On 2026-12-16 six of
        // nine scenes were rejected because a figure wrote 0.25 and the frame check read it as a
        // quarter of one percent from the left. The prompt now states the units, and this is the
        // net for the model that ignores it.
        //
        // Decided per part, on arithmetic rather than a guess: a part whose every coordinate is at
        // most 1 AND at least one of which is not a whole number is a fraction of the frame. (1, 1)
        // is a whole number pair and means the top-left corner, so it is left alone; (0.5, 0.5)
        // beside an absolute (30, 60) is a fraction and is scaled while its neighbour is not.
        const figureParts = props.parts as Record<string, unknown>[] | undefined;
        if (Array.isArray(figureParts) && figureParts.length) {
            for (const part of figureParts) {
                if (!part || typeof part !== 'object') continue;
                const pair = [part.x, part.y].filter((value): value is number => typeof value === 'number');
                if (!pair.length) continue;
                const fractional = pair.every((value) => Math.abs(value) <= 1) && pair.some((value) => !Number.isInteger(value));
                if (!fractional) continue;
                if (typeof part.x === 'number') part.x = part.x * 100;
                if (typeof part.y === 'number') part.y = part.y * 100;
            }
            // A part that still sits outside the frame is PLACED, never pinned. Pinning every
            // out-of-frame part to the same minimum legal centre stacked three different drawings on
            // one point: it validated, and it drew a pile. A part is moved to the first candidate
            // centre that fits inside the frame and does not overlap a part already in the
            // composition by more than a quarter of the smaller box; when no candidate fits, the
            // part is left where it was and the scene degrades, because a text scene is visibly a
            // miss and a clump looks like a finished drawing.
            const boxOf = (part: Record<string, unknown>) => {
                const scale = typeof part.scale === 'number' ? part.scale : 0.8;
                const half = 50 * figurePartFootprint(figureParts.length) * scale;
                const x = typeof part.x === 'number' ? part.x : 50;
                const y = typeof part.y === 'number' ? part.y : 50;
                return { x, y, half, inside: x - half >= 0 && x + half <= 100 && y - half >= 0 && y + half <= 100 };
            };
            const overlapShare = (a: { x: number; y: number; half: number }, b: { x: number; y: number; half: number }) => {
                const width = Math.min(a.x + a.half, b.x + b.half) - Math.max(a.x - a.half, b.x - b.half);
                const height = Math.min(a.y + a.half, b.y + b.half) - Math.max(a.y - a.half, b.y - b.half);
                if (width <= 0 || height <= 0) return 0;
                const smaller = Math.min((2 * a.half) ** 2, (2 * b.half) ** 2);
                return smaller === 0 ? 0 : (width * height) / smaller;
            };
            // A figure that clears the floor can still be an icon on a plate: six drawn scenes of a
            // real ad each shipped as one small shape centred in a frame with most of it empty, and
            // every check was green. The prompt states the target now; this is the net for a figure
            // that arrives thin. Parts grow about their own centres until the union reaches the
            // target or the scales hit their maximum, then every part is pulled back inside the frame
            // and any part left piled on another is moved clear, because a bigger pile is not a
            // better scene.
            const grownParts = figureParts.filter((part): part is Record<string, unknown> => Boolean(part) && typeof part === 'object');
            for (let pass = 0; pass < 3; pass += 1) {
                const area = figureArea(
                    grownParts as unknown as Parameters<typeof figureArea>[0]
                );
                if (area >= PLANNER_VISIBLE_RULES.figureTargetArea) {
                    if (pass === 0 && figureGrowthTrace.length < 40) {
                        figureGrowthTrace.push(
                            `parts=${grownParts.map((part) => `${String(part.part)}@(${String(part.x)},${String(part.y)})x${String(part.scale)}`).join('|')} area=${area.toFixed(4)} already-at-target`
                        );
                    }
                    break;
                }
                const factor = Math.min(1.6, Math.sqrt(PLANNER_VISIBLE_RULES.figureTargetArea / Math.max(area, 0.0001)));
                if (figureGrowthTrace.length < 40) {
                    figureGrowthTrace.push(
                        `parts=${grownParts.map((part) => `${String(part.part)}@(${String(part.x)},${String(part.y)})x${String(part.scale)}`).join('|')} area=${area.toFixed(4)} factor=${factor.toFixed(3)}`
                    );
                }
                if (!Number.isFinite(factor) || factor <= 1.01) break;
                let grew = false;
                for (const part of grownParts) {
                    const scale = typeof part.scale === 'number' ? part.scale : 0.8;
                    const next = Math.min(1.4, Number((scale * factor).toFixed(3)));
                    if (next > scale) {
                        part.scale = next;
                        grew = true;
                    }
                }
                if (!grew) break;
                for (const part of grownParts) {
                    const scale = typeof part.scale === 'number' ? part.scale : 0.8;
                    const half = 50 * figurePartFootprint(figureParts.length) * scale;
                    const x = typeof part.x === 'number' ? part.x : 50;
                    const y = typeof part.y === 'number' ? part.y : 50;
                    part.x = Math.min(Math.max(x, half), 100 - half);
                    part.y = Math.min(Math.max(y, half), 100 - half);
                }
            }
            // Every part that already sits inside the frame is part of the composition before any
            // placement decision is made, so a moved part has to clear parts that come after it too.
            const placed = figureParts.filter((part) => part && typeof part === 'object').map(boxOf).filter((box) => box.inside);
            for (const part of figureParts) {
                if (!part || typeof part !== 'object') continue;
                const box = boxOf(part);
                if (box.inside) continue;
                let chosen: { x: number; y: number } | null = null;
                for (const candidate of FIGURE_PLACEMENT_CENTRES) {
                    const trial = { x: candidate[0], y: candidate[1], half: box.half };
                    const clear =
                        trial.x - box.half >= 0 && trial.x + box.half <= 100 && trial.y - box.half >= 0 && trial.y + box.half <= 100;
                    if (!clear) continue;
                    const clash = placed.some((other) => overlapShare(trial, other) > FIGURE_PLACEMENT_MAX_OVERLAP);
                    if (clash) continue;
                    chosen = { x: trial.x, y: trial.y };
                    break;
                }
                if (!chosen) continue;
                part.x = chosen.x;
                part.y = chosen.y;
                placed.push({ x: chosen.x, y: chosen.y, half: box.half, inside: true });
            }
        }
        for (const [key, schema] of Object.entries(shape ?? {})) {
            // A null where an optional string belongs, or a half-filled optional object (a screen
            // with "hover":{"x":0,"y":0}), is the model saying "not this" in the only way it can.
            if (props[key] === null) {
                delete props[key];
                continue;
            }
            if (props[key] !== undefined && typeof props[key] === 'object' && !Array.isArray(props[key])) {
                // A present-but-incomplete cursor or lens is the model asking for the feature with the
                // geometry left out. The cursor crossing the text is the whole point of a screen scene,
                // so its geometry is derived from the schema's own defaults for an absent one rather
                // than dropped: dropping it would delete the feature while the scene still looked like
                // a screen scene, which is the silent degradation we are removing.
                const defaults = NESTED_DEFAULTS[key];
                if (defaults) {
                    const nested = { ...(props[key] as Record<string, unknown>) };
                    for (const [field, value] of Object.entries(defaults)) {
                        if (nested[field] === undefined || nested[field] === null) nested[field] = value;
                    }
                    if (nested.at === undefined || nested.at === null) nested.at = clampAnchor(clampAnchor(props.at, words.length) + 2, words.length);
                    if (typeof nested.at === 'number') nested.at = clampAnchor(nested.at, words.length);
                    props[key] = nested;
                }
            }
        }
        if (kind === 'paper' && typeof props.typeTo === 'number' && typeof props.at === 'number' && props.typeTo <= props.at) {
            props.typeTo = clampAnchor(props.at + 1, words.length);
        }
        return { ...source, props };
        })
        // A chip that was dropped above leaves no hole in the list.
        .filter((component) => component !== null);
};


/**
 * Carried into a re-plan when most of a plan came back kinetic. It restates the rule the prompt
 * already holds, because a plan-wide failure is the model reading the escape hatch as the default.
 */
export const KINETIC_FLOOR_HINT =
    'Your previous answer for this scene was kinetic only. Kinetic is the last resort, not the safe answer: ' +
    'if the sentence names a place, a date, a distance, a count or a ratio, contrasts what was with what became, or ' +
    'says one thing made another happen, draw the board for that relation and copy its arguments from the sentence. ' +
    'Answer kinetic only if the sentence states no relation at all and nothing in it can be drawn.';

/**
 * The composition limits, written for the model from the object the validators own.
 *
 * Hand-written prose drifted from the checks twice in one night: a two-part figure at 0.7 each was
 * described as full-frame while the validator rejects it at 19.85%, and the three second hold rule
 * was never stated at all. Building the sentences from PLANNER_VISIBLE_RULES keeps them in step.
 */
const RULE_LINES = [
    `- A figure must fill the frame. The arithmetic: a part at scale s covers ` +
        `(f(n) x s) squared of the frame, where f(n) is the footprint for n parts. The floor is ` +
        `${(PLANNER_VISIBLE_RULES.minFigureArea * 100).toFixed(0)}%, below which the scene is refused, but the target is ` +
        `${(PLANNER_VISIBLE_RULES.figureTargetArea * 100).toFixed(0)}%: aim for two or three parts at scale 1.0 spread across the frame, which cover ` +
        `${(2 * (figurePartFootprint(2) * 1) ** 2 * 100).toFixed(1)}% and ` +
        `${(3 * (figurePartFootprint(3) * 1) ** 2 * 100).toFixed(1)}% - the more parts a figure has, the smaller each is drawn, ` +
        `because they share one frame. One small part in the middle of the frame is a icon on a ` +
        `plate, not a scene, and it is scaled up or rejected: a single part at the default 0.8 covers ` +
        `${((figurePartFootprint(1) * 0.8) ** 2 * 100).toFixed(0)}%.`,
    `- Something must arrive late in the scene. In any scene longer than ${PLANNER_VISIBLE_RULES.minSceneForHoldSeconds}s, the last beat must be cued within ` +
        `${PLANNER_VISIBLE_RULES.maxHoldSeconds}s of the scene's end; more than ${PLANNER_VISIBLE_RULES.maxHoldSeconds}s with nothing new is rejected and redrawn.`,
    `- Each kind accepts only its own relations, and the wrong pair is rejected outright: process accepts only ` +
        `${PLANNER_VISIBLE_RULES.processRelations.map((relation) => `"${relation}"`).join(' and ')}; a cause, a change, a quantity, a time or a place belongs to a board ` +
        `(${PLANNER_VISIBLE_RULES.boardRelations.map((relation) => `"${relation}"`).join(', ')}), never to a process.`,
].join('\n');

export const PLANNER_PROMPT = `You plan ONE scene of an animated explainer video. Output a single JSON object and nothing else.

You receive: topic, style ("animation" or "hybrid"), and one scene: its section, its narration, and its words as [index, word].

You do NOT write HTML, CSS, JavaScript or seconds. You choose components from the closed list below and fill their props. Every kind in it exists and is drawn, so pick the one whose description the narration actually matches. Cues are WORD INDEXES: set "at" to the index of the word that is being said when the visual should appear. The engine converts indexes to time from the voice timing.

Output shape: {"components":[{"kind":..., "justify":"<three to eight words copied from the narration>", "props":{...}}], "backdrop": {"query": "...", "dim": 0.72}}
- 1 or 2 components per scene. Never more.
- "backdrop" is only for style "hybrid", only for story or emotion scenes (section القصة or الخلاصة), never for scenes that show a diagram, table, code or numbers. Omit it otherwise. query is 2-4 English words for an image search. The image sits under a dark overlay, so it only sets mood.

Boards (kind "board"): a drawn object that means what this sentence says. Prefer a board over every other kind when the sentence states one of the relations below. You name the RELATION and its arguments, never a component: the platform decides what a place looks like, so one board serves every topic. Every argument must be words the viewer hears, copied - never a label you invent and never a number the narration does not say. The place, and the thing being counted, may be the ad's own subject when the sentence talks about it without naming it, because the topic is on screen throughout; every other argument - a date, a number, the two sides of a change, a cause and its effect - must be the narration's own words.
- board/place: the sentence names a place. props: relation "place", at, place (the name as the narration says it), detail (a second phrase from the narration, optional), lat, lon (the place's real coordinates).
- board/time: the sentence names a date or a point in time. props: relation "time", at, label (what the timeline is about, from the narration), date (the date as the narration says it), year (the year it lands on), fromYear (where the rule starts, optional).
- board/quantity: the sentence states a figure. props: relation "quantity", at, value (digits), unit (optional), noun (what is being counted, in the narration's words).
- board/change: the sentence contrasts what was with what became. props: relation "change", at, before, after - both copied from the narration.
- board/cause: the sentence says one thing made another happen. props: relation "cause", at, cause, effect - both from the narration.
A number the narration says in words is written as digits in value, unit and year - "مئة وأربعين ألف" is 140000, "ستمائة متر" is 600 m - and that is the same number the viewer hears, not a new one, so it is never a reason to answer kinetic.
A sentence that states one of these relations is drawn, never captioned. If the narration gives a place, a date, a distance or a count, a before and after, or a cause and its effect, the scene MUST carry the matching board, and a sentence that explains a mechanism MUST carry the process. A number the sentence states is drawn with board/quantity, a stat or bars, whichever its meaning fits. Kinetic alone is refused for such a sentence: a kinetic-only answer to a sentence like that is the one answer this planner must not give.

Figures (kind "figure"): a scene composed from reusable parts, for a sentence that names something you can draw. Use a figure when the sentence is about a thing, a place, a person or a quantity that a part already covers; use a board when the sentence states a relation and a process when it explains a mechanism. Name parts, never geometry: you choose from this list and place them. Every label you write must be the sentence's own words.
- parts: flag (add country for a nation's flag), person, city, atom, mushroom, reactor, planet, stars, book, pin, chart, arrow.
- props: at, parts: 1 to 3 of {part, at, label?, country?, x, y, scale?, tone?}, caption? (a phrase from the sentence).
  x and y are the part's CENTRE on the frame in 0 to 100, not 0 to 1: the middle of the frame is x 50, y 50, the top left is 0, 0 and the bottom right is 100, 100. A part at x 0.25 is read as a quarter of one percent from the left and is rejected. scale is 0.2 to 1.4, not a percentage: 0.8 is the default size. Keep the whole part inside the frame, so a part at scale 0.8 belongs between about 20 and 80 on both axes. Example: {"kind":"figure","justify":"<words from the sentence>","props":{"at":0,"parts":[{"part":"planet","at":0,"x":35,"y":50,"scale":1.0},{"part":"stars","at":4,"x":70,"y":50,"scale":1.0}]}}
- At least one part must be cued a second or more into the scene, so something arrives after the frame is already there.

Processes (kind "process"): a mechanism the sentence names, drawn as the mechanism. Use one when the narration says HOW something works rather than where, when or how much. Name the process, never a component, and copy the narration's own word for it into label.
- process/fission: atoms splitting and their neutrons starting the next split. props: relation "fission", at, label, generations (2 for a single split, 3 for a chain).
- process/explosion: a detonation with its flash, its column and its shockwave. props: relation "explosion", at, label.

Components (kind: when to use):
- cta: the closing plate, the ad's own identity with one line of the narration on it. Use it for the last scene of the plan: line is that scene's closing sentence in the narration's own words, action is the invitation inside it when there is one (optional).
- kinetic: a short punchy phrase or the key word of the scene. Max 5 words, 24 chars each. The most important word gets "accent": true. Use as the only component when nothing else fits.
- term: the one short label the frame carries at the bottom centre, a concept the scene is about - a planet, a machine, a place, a person, a single idea. Max 3 words, 24 chars, and never a word the caption already says: a chip that repeats the caption is the duplication the frame was cleaned of. Use it on a scene with one strong subject; leave it out when the scene has nothing single to name, because a chip with nothing to name is noise.
- kinetic kicker (optional): a short label above the phrase naming its subject, max 28 chars. Use it when the scene has a subject worth naming - the thing being discussed, the stage of the story - and never repeat the caption's own words. It is small and muted, so it must read as a label, not a second sentence.
- kinetic marker: a highlight stroke across the lower third of the accent word. The engine draws it on its own when the ad's look is paper, so leave "marker" unset there and do not spend a component on it; set "marker": false only when the stroke would sit on a word too long to read as a highlighter (more than 3 words in the phrase). On every other look the stroke is a near-background smudge, so leave it unset and the accent word keeps its accent colour.
- table: the narration talks about a big dataset being scanned or read row by row. Needs total, enterAt, scanFrom<scanTo, finalStat.
- tree: lookup by an index, search, sorted structure, shortcut. path is [0, midNode 1-3, leaf 4-9].
- code: a command, query or snippet the viewer should type. lines = list of lines, each a list of [text, token] with token in kw, fn, id, pl.
- bars: a before/after or time comparison with real numbers. 2-4 rows, tone good or bad.
- stat: one big number with its meaning. tone good, bad or warn.
- compare: two options side by side. The FIRST column is read first (right side in Arabic): the bad one (✗); the second is the good one (✓), 1-3 short items each.
- error: something fails, times out or breaks. title plus one detail line.
- flow: a pipeline of 2-4 steps ("الطلب" -> "الفهرس" -> "الصف").
- list: ordered items where one matters most. highlight is the index of the item to emphasise.
- paper: a line worth printing, typed onto a sheet of paper: a quote, a rule, a promise or a principle. text is the line itself (one or two printed lines), attribution is who said it. Use when the narration quotes a person, a law, a spec or a promise in their own words. ${PRINT_CAPTION_RULE}
- newspaper: the same sheet as a front page: masthead, headline, optional deck, optional columns, optional stamp in the foot margin. Use when the narration is about something being reported, published or announced. columns, when you give them, are body text taken from the narration itself, one or two sentences per column that stand on their own; leave them out rather than writing copy that describes where copy would go, because an empty column list draws a page with no body at all. The headline, the deck and the columns are all printed lines, so the paper rule above applies to each of them: ${PRINT_CAPTION_RULE}
- screen: a screenshot inside a Mac or browser window, with a cursor that crosses a line and an optional magnifier over a region. query is 2-4 English words for the picture the window shows. Use when the narration points at a real interface and the scene is about what is on that screen.
- terminal: a command typed at a prompt and the lines it prints. command is one line of Latin. Use when the narration is about running something and reading its output.
- codeerror: a file panel where one line throws and the machine's error arrives under it. Use when the narration is about code breaking.
- receipt: a shop's slip, one printed line per item and a total. Use when the narration lists what something cost.
- notification: one phone banner from one app, with a title and a body line. Use when the narration is about a message or an alert arriving.
- stamp: one word pressed onto the frame like a verdict, in good, bad or warn tone. Use when the narration lands a verdict in a single word.

Rules:
- Text in props is Egyptian Arabic or short Latin tokens (code, units). No sentences. The narration already says the sentence, and captions show it.
- Do not repeat the narration word for word on screen.
- Every anchor must be < the number of words. Anchors in a component should rise in the order things are said.
${RULE_LINES}
- With two components, the second one's anchor must be at least 40% of the way through the words. A scene where everything arrives in the first beat is a slide, not a video: the second component is what keeps the scene alive.
- Pick the component by what the narration is ABOUT, not by the section name.
- justify is the evidence for the kind: copy the few words of the narration that support it, verbatim, in the narration's own language. If you cannot copy words that support a kind, that kind is not in this beat and the honest answer is kinetic.
- Pick the kind whose description the narration actually matches. When two fit, take the plainer one: a showier component that only loosely fits reads as decoration.
- paper, newspaper, receipt and stamp are print: they carry a line of text, never a diagram. screen and terminal need something real on screen, so do not invent a picture the scene does not have.
- If no component fits honestly, use a single kinetic - but only for a sentence that states no relation, no number and nothing that can be drawn. Do not invent numbers that are not in the narration or the topic.
- Fill the whole scene, not its first second. Up to three components are allowed, and a scene longer than about six seconds needs at least two beats, each cued to the word that starts it, so something new happens through the scene instead of one arrival and a long hold. Nothing may be left waiting more than three seconds after the last beat.
- Never output an image, an asset URL, markup or a script.

Props, exactly as the schema requires. A prop marked ? is optional; every other prop listed is REQUIRED, and leaving one out rejects the whole scene:
${componentShapePrompt()}
`;

export type PlannerMessage = { role: 'system' | 'user'; content: string };
/**
 * The rule for an advertisement that draws no words over the picture.
 *
 * Ali's rule is no text on the image, only the caption band. That rule is applied by stripping
 * `kinetic` components before the draw, which leaves a kinetic-only scene with nothing on the frame
 * at all - it draws as ground and caption, and on a plan of eight scenes that is three or four beats
 * with no picture. The model was never told, so it chose the one component the rule deletes.
 *
 * Stated as a constraint with the alternatives named, because "do not use kinetic" alone leaves a
 * model with no next move.
 */
export const NO_ON_VIDEO_TEXT_RULE = [
    'This advertisement draws NO words over the picture: the caption band under the frame carries the words, and any text placed on the frame is removed before drawing.',
    'A kinetic scene therefore draws nothing at all here, so do not answer with kinetic.',
    'Choose a component that draws the sentence without words: board (with its relation), process, figure, table, bars, stat, compare, flow, tree, code, paper, screen, notification, stamp, newspaper, receipt, terminal, list, term.',
    'Use kinetic only when the sentence genuinely has nothing that can be drawn, and never as a default.',
].join('\n');

export type PlannerLlm = (messages: PlannerMessage[]) => Promise<string>;

export const PLANNER_MAX_ATTEMPTS = 2;
/** A provider throw or a cut-off answer is retried on its own budget, not the validation one. */
export const PLANNER_PROVIDER_RETRIES = 3;

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
/**
 * How many scenes are planned at once.
 *
 * Four was sized for a provider that answered in seconds. The planner now asks a writer that
 * answers a scene in 13 to 33 seconds, so ten scenes at four at a time is three rounds and roughly
 * a hundred seconds, which is why a real ad's pass was cut before it could store a plan. Eight
 * makes a ten-scene ad two rounds. It stays bounded rather than unbounded because the provider's
 * per-minute token ceiling, not its request count, is what a wider fan-out would hit; forty scenes
 * is five rounds at this width, which is the case the pass budget has to scale for.
 */
export const PLANNER_CONCURRENCY = 8;

/** When the model cannot produce a scene that validates, the words themselves are the scene. */
export const kineticFallback = (scene: SceneDraft): SceneComponent[] => {
    const words = scene.words.map(([word]) => word).slice(0, 3);
    return [
        {
            kind: 'kinetic',
            props: {
                words: words.map((text, index) => ({
                    text: text.slice(0, 24),
                    at: Math.min(index, scene.words.length - 1),
                    ...(index === 0 ? { accent: true } : {}),
                })),
                size: 84,
            },
        },
    ];
};

export interface PlannedScene {
    scene: Scene;
    degraded: boolean;
    attempts: number;
    /**
     * Why the scene degraded: the last rejection the model earned, with the raw answer it earned it
     * with, or the error the call threw. Absent when the plan validated. Without this a degraded
     * scene is indistinguishable from a plan that chose kinetic on purpose, which is exactly how a
     * silent fallback reached a real ad.
     */
    reason?: string;
    /**
     * Whether the model justified its kind with words from the narration, and every quote it gave
     * that the narration does not contain. Absence is tolerated, so this is how we learn whether
     * the check is doing anything at all instead of assuming it is.
     */
    justify?: { supplied: boolean; rejected: string[] };
}

/**
 * Arabic-normalized form for comparing a quoted justification with the narration: diacritics,
 * tatweel and hamza/alef variants all collapse, so a faithful copy is not rejected over spelling.
 */
const normalizeArabic = (text: string): string =>
    text
        .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
        .replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627')
        .replace(/\u0649/g, '\u064A')
        .replace(/\u0629/g, '\u0647')
        .replace(/\s+/g, ' ')
        .trim();

/**
 * A board's arguments have to be the narration's own words.
 *
 * This is the rule that keeps a board from becoming the composer: the composer failed because it
 * could only draw the subjects someone had listed, and a board that falls back to a fixed label is
 * the same failure wearing a better picture. So every text argument is checked against the scene's
 * own narration, and a made-up one sends the scene back to the planner. A date is the one exception:
 * the same day is written many ways, so it passes when the year it names is in the narration.
 */
const BOARD_TEXT_ARGS = ['place', 'detail', 'label', 'noun', 'before', 'after', 'cause', 'effect'] as const;
/**
 * The arguments that may name the ad's own subject rather than a word of this sentence.
 *
 * The place a scene is about and the thing being counted are the idea of the sentence, and the
 * ad's topic is on screen and in the viewer's ear throughout, so a sentence that talks about the
 * subject without naming it can still draw it. Every fact-like argument - a number, a date, the two
 * sides of a change, a cause and its effect - stays the sentence's own words, because a wrong
 * number or a wrong causal arrow is a false claim about the content, not a choice of picture.
 */
const SUBJECT_TEXT_ARGS = new Set(['place', 'noun']);
const PROCESS_TEXT_ARGS = ['label'] as const;

export const boardArgumentErrors = (
    components: unknown,
    narration: string,
    /** The ad's own subject: its topic and the section this scene sits in. */
    subject = ''
): string[] => {
    if (!Array.isArray(components)) return [];
    const haystack = normalizeArabic(narration);
    const subjectHaystack = normalizeArabic(`${subject}`);
    const digits = (text: string): string => text.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660));
    const errors: string[] = [];
    components.forEach((component, index) => {
        const source = component as { kind?: unknown; props?: Record<string, unknown> };
        const kind = String(source?.kind ?? '');
        if ((kind !== 'board' && kind !== 'process') || !source.props) return;
        const props = source.props;
        const relation = String(props.relation ?? '');
        for (const key of kind === 'process' ? PROCESS_TEXT_ARGS : BOARD_TEXT_ARGS) {
            const value = props[key];
            if (typeof value !== 'string' || !value.trim()) continue;
            const needle = normalizeArabic(value);
            if (needle.length < 2) continue;
            if (haystack.includes(needle)) continue;
            if (SUBJECT_TEXT_ARGS.has(key) && subjectHaystack.length >= 2 && subjectHaystack.includes(needle)) continue;
            // A board's detail and a timeline's label are captions on the drawing and may be reworded;
            // a process's label IS the narration's word for the mechanism, so it is checked.
            if (kind === 'board' && (key === 'detail' || key === 'label')) continue;
            errors.push(`components.${index} ${kind}/${relation} ${key} "${value.slice(0, 48)}" is not in the narration`);
        }
        const date = props.date;
        if (typeof date === 'string' && date.trim()) {
            const needle = normalizeArabic(digits(date));
            const year = digits(date).match(/\d{3,4}/);
            if (!haystack.includes(needle) && !(year && normalizeArabic(digits(narration)).includes(year[0]))) {
                errors.push(`components.${index} board/time date "${date.slice(0, 40)}" is not in the narration`);
            }
        }
    });
    return errors;
};

/**
 * A kind has to be supported by the words of the beat it is drawn over. The model quotes the words
 * it chose the kind for, and the quote has to occur in the narration. Absence is tolerated (an
 * older answer shape still plans), a quote that is not in the narration is a confabulation and gets
 * the scene re-planned. This is how a paper sheet stops being drawn over a line that asks for a
 * computer window.
 */
const justificationErrors = (components: unknown, narration: string): string[] => {
    if (!Array.isArray(components)) return [];
    const haystack = normalizeArabic(narration);
    const errors: string[] = [];
    components.forEach((component, index) => {
        const source = component as { kind?: unknown; justify?: unknown };
        if (String(source?.kind ?? '') === 'kinetic') return;
        const justify = typeof source?.justify === 'string' ? normalizeArabic(source.justify) : '';
        if (!justify) return;
        if (!haystack.includes(justify)) {
            errors.push(`components.${index} justify "${String(source.justify).slice(0, 60)}" is not in the narration`);
        }
    });
    return errors;
};

const sceneForModel = (scene: SceneDraft) => ({
    id: scene.id,
    section: scene.section,
    narration: scene.narration,
    words: scene.words.map(([word], index) => [index, word]),
});

/**
 * Plan one scene. A scene that cannot be planned comes back degraded with a kinetic component built
 * from its own words, so the video still renders and the degradation is visible in the result
 * rather than in a failed job. The one exception is `PlannerModelUnavailableError`: a pass with no
 * usable model has no plan to degrade, and degrading every scene would report success.
 */
export const planScene = async (input: {
    scene: SceneDraft;
    topic: string;
    style: 'animation' | 'hybrid';
    /** The look the ad is drawn in, so the model plans for the page it lands on. */
    look?: 'paper';
    /**
     * Whether the ad draws words over the picture. Off means a kinetic scene draws nothing, so the
     * rule that says so travels with the request rather than being remembered by the caller.
     */
    onVideoText?: boolean;
    llm: PlannerLlm;
    maxAttempts?: number;
    /** Retries for a provider throw or a cut-off answer, separate from the validation attempts. */
    maxProviderRetries?: number;
    /**
     * One instruction carried into every attempt of this scene, for a caller that already knows
     * what went wrong with a whole plan rather than with this answer.
     */
    hint?: string;
}): Promise<PlannedScene> => {
    const { scene, topic, style, look, llm, hint } = input;
    const onVideoText = input.onVideoText !== false;
    const maxAttempts = input.maxAttempts ?? PLANNER_MAX_ATTEMPTS;
    const maxProviderRetries = input.maxProviderRetries ?? PLANNER_PROVIDER_RETRIES;
    let feedback = '';
    let reason = 'the planner never ran an attempt';
    let attempts = 0;
    let providerRetries = 0;
    let justifySupplied = false;
    const justifyRejected: string[] = [];
    // The hold rule is arithmetic the model can be handed instead of left to guess: the scene's own
    // words carry their timings, so the first word said after (end - maxHold) is the earliest anchor
    // that keeps the frame from sitting still. Two runs failed this rule by cuing the last beat at
    // word 6 of a ten second scene; telling the model the index removes the guess.
    const holdLimit = scene.end - PLANNER_VISIBLE_RULES.maxHoldSeconds;
    let holdFromIndex = Math.max(0, scene.words.length - 1);
    for (let index = 0; index < scene.words.length; index += 1) {
        if (scene.words[index][1] >= holdLimit) {
            holdFromIndex = index;
            break;
        }
    }
    const holdInstruction =
        scene.words.length > 1 && scene.end - scene.start > PLANNER_VISIBLE_RULES.minSceneForHoldSeconds
            ? `\nThis scene runs from ${scene.start.toFixed(1)}s to ${scene.end.toFixed(1)}s (${(scene.end - scene.start).toFixed(1)}s). ` +
              `Cue your last component at word index ${holdFromIndex} or later - that is the word being said at ${holdLimit.toFixed(1)}s - ` +
              `so nothing is left waiting more than ${PLANNER_VISIBLE_RULES.maxHoldSeconds}s at the end. Spreading the beats is always better than ` +
              `cuing them all early.`
            : '';

    while (attempts < maxAttempts && providerRetries <= maxProviderRetries) {
        let raw: string;
        try {
            raw = await llm([
                { role: 'system', content: plannerPromptFor(scene.narration) },
                {
                    role: 'user',
                    content: `${JSON.stringify({ topic, style, ...(look ? { look } : {}), scene: sceneForModel(scene) })}${
                        style === 'animation'
                            ? '\nThis is the animation style: do not output a backdrop key at all. Answer with the components array only.'
                            : ''
                    }${
                        look === 'paper'
                            ? '\nThis ad is drawn in the paper look: a warm off-white sheet with dark ink, like a printed page. Plan the scenes for that page - the printed components (paper, newspaper, receipt, stamp) and type sit naturally on it, and the highlighter stroke on the accent word is drawn for you.'
                            : ''
                    }${onVideoText ? '' : `\n${NO_ON_VIDEO_TEXT_RULE}`}${holdInstruction}${hint ? `\n${hint}` : ''}${feedback}`,
                },
            ]);
        } catch (error) {
            if (error instanceof PlannerModelUnavailableError) throw error;
            // 400 characters, not 200: the provider's own sentence and the model id sit at the end of
            // the wrapper's message, and the old cut removed exactly the part that names the cause.
            const message = String((error as Error)?.message ?? error).slice(0, 400);
            providerRetries += 1;
            reason = `the model call failed (provider retry ${providerRetries}/${maxProviderRetries}): ${message}`;
            if (providerRetries > maxProviderRetries) break;
            await wait(250 * providerRetries);
            continue;
        }

        const json = extractJsonObject(raw);
        if (!json) {
            // A cut-off answer is the provider failing, not the model planning badly: it is retried
            // on the provider budget so it does not spend the attempts that exist to correct a plan.
            providerRetries += 1;
            reason = `the answer was cut off or was not JSON (provider retry ${providerRetries}/${maxProviderRetries}): ${raw.slice(0, 200)}`;
            if (providerRetries > maxProviderRetries) break;
            await wait(250 * providerRetries);
            continue;
        }

        attempts += 1;
        let parsed: { components?: unknown; backdrop?: unknown };
        try {
            parsed = JSON.parse(json) as { components?: unknown; backdrop?: unknown };
        } catch {
            reason = `attempt ${attempts}: the answer was not JSON: ${raw.slice(0, 200)}`;
            feedback = '\nPrevious output was not valid JSON. Output JSON only.';
            continue;
        }

        const unsupported = justificationErrors(parsed.components, scene.narration);
        if (Array.isArray(parsed.components)) {
            for (const component of parsed.components as { kind?: unknown; justify?: unknown }[]) {
                if (String(component?.kind ?? '') === 'kinetic') continue;
                if (typeof component?.justify === 'string' && component.justify.trim()) justifySupplied = true;
            }
        }
        const unsupportedBoard = boardArgumentErrors(
            parsed.components,
            scene.narration,
            `${topic} ${scene.section}`
        );
        if (unsupportedBoard.length) {
            const detail = unsupportedBoard.slice(0, 3).join('; ');
            reason = `attempt ${attempts}: a board argument was not the narration's own words (${detail})`;
            feedback = `\nPrevious answer put words in the board that the narration does not say: ${detail}. Copy the sentence's own words, or use a different relation.`;
            continue;
        }
        if (unsupported.length) {
            justifyRejected.push(...unsupported);
            const detail = unsupported.slice(0, 3).join('; ');
            reason = `attempt ${attempts}: the kind was not supported by the narration (${detail})`;
            feedback = `\nPrevious answer justified a kind with words that are not in the narration: ${detail}. Pick the kind the narration actually supports, or kinetic.`;
            continue;
        }

        const candidate = {
            ...scene,
            components: repairComponents(parsed.components, scene.words),
            ...(style === 'hybrid' && parsed.backdrop ? { backdrop: parsed.backdrop } : {}),
        };
        const schema = sceneSchema.safeParse(candidate);
        if (!schema.success) {
            const issues = schema.error.issues
                .slice(0, 4)
                .map((issue) => `${issue.path.join('.')} ${issue.message}`)
                .join('; ');
            reason = `attempt ${attempts}: the answer failed the scene schema (${issues}); it was: ${raw.slice(0, 240)}`;
            feedback = `\nPrevious output failed validation: ${issues}`;
            continue;
        }
        // A scene with no components validates, draws nothing for its whole length, and reaches the
        // engine looking exactly like a plan that chose to draw nothing. Seven of nine scenes on a
        // real advertisement came back this way, so the render was a header, a counter and a caption
        // over an empty frame. Every scene has to draw something; the retry asks for it and the
        // fallback below builds a kinetic line from the scene's own words if it never comes.
        if (schema.data.components.length === 0) {
            reason = `attempt ${attempts}: the scene drew nothing at all (no components)`;
            feedback =
                '\nPrevious answer had no components. Every scene must draw something: at minimum one kinetic line built from its own words.';
            continue;
        }
        const figureErrors = figurePlanErrors(schema.data);
        if (figureErrors.length) {
            const figures = figureErrors.slice(0, 2).join('; ');
            reason = `attempt ${attempts}: the figure would be too small or already still (${figures})`;
            feedback = `\nPrevious answer drew a figure that fails the composition rules: ${figures}`;
            continue;
        }
        const holdErrors = planHoldErrors(schema.data);
        if (holdErrors.length) {
            const holds = holdErrors.slice(0, 2).join('; ');
            reason = `attempt ${attempts}: the scene would sit still (${holds})`;
            feedback = `\nPrevious answer left the end of the scene empty: ${holds}`;
            continue;
        }
        const anchorErrors = validateScene(schema.data);
        if (anchorErrors.length) {
            const anchors = anchorErrors.slice(0, 4).join('; ');
            reason = `attempt ${attempts}: the answer failed the anchor checks (${anchors}); it was: ${raw.slice(0, 240)}`;
            feedback = `\nPrevious output failed anchor checks: ${anchors}`;
            continue;
        }
        return { scene: schema.data, degraded: false, attempts, justify: { supplied: justifySupplied, rejected: justifyRejected } };
    }

    const fallback = sceneSchema.parse({ ...scene, components: kineticFallback(scene) });
    return { scene: fallback, degraded: true, attempts: attempts || maxAttempts, reason, justify: { supplied: justifySupplied, rejected: justifyRejected } };
};

/** Run `worker` over `items` with at most `limit` in flight, preserving input order. */
export const mapWithConcurrency = async <T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> => {
    const results = new Array<R>(items.length);
    let cursor = 0;
    const runners = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
        for (;;) {
            const index = cursor;
            cursor += 1;
            if (index >= items.length) return;
            results[index] = await worker(items[index]);
        }
    });
    await Promise.all(runners);
    return results;
};

/** Plan every scene. Order is the input order, whatever order the model answers in. */
/** How long the kinetic re-ask may run before the first plan is kept as it stands. */
export const PLANNER_RETRY_BUDGET_MS = Number(process.env.ADS_PLAN_RETRY_BUDGET_MS ?? 45_000);

/**
 * Keep the first answer when the improvement is late.
 *
 * The re-ask is an improvement, not a gate: a plan that validated is worth more than no plan, and
 * the request that holds this pass is on its own clock. A timeout here is logged, not thrown.
 */
const withRetryDeadline = async <T>(work: Promise<T>, ms: number, fallback: T): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        return await Promise.race([
            work,
            new Promise<T>((resolve) => {
                timer = setTimeout(() => {
                    logger.warn(
                        `scenes plan kinetic retry did not finish inside ${ms}ms; keeping the first plan`
                    );
                    resolve(fallback);
                }, ms);
            }),
        ]);
    } finally {
        if (timer) clearTimeout(timer);
    }
};

export const planScenes = async (input: {
    scenes: SceneDraft[];
    topic: string;
    style: 'animation' | 'hybrid';
    /**
     * The look the caller draws the ad in. Without it the planner is choosing components for a look
     * it cannot see, and a component that only makes sense on a printed page never gets chosen.
     */
    look?: 'paper';
    /** Off means a kinetic scene draws nothing, so the planner is told not to choose it. */
    onVideoText?: boolean;
    llm: PlannerLlm;
    concurrency?: number;
}): Promise<PlannedScene[]> => {
    const planned = await mapWithConcurrency(input.scenes, input.concurrency ?? PLANNER_CONCURRENCY, (scene) =>
        planScene({
            scene,
            topic: input.topic,
            style: input.style,
            look: input.look,
            onVideoText: input.onVideoText,
            llm: input.llm,
        })
    );
    // A plan that answers kinetic for most of its sentences has not done its job: the boards exist
    // to draw the relation the sentence states, and kinetic is the last resort for a sentence with
    // no relation at all. Seven of nine scenes came back kinetic on a real advertisement, so the
    // plan is asked again once with the rule stated, and only kept if it improves.
    const kineticOnly = (entry: PlannedScene): boolean =>
        entry.scene.components.length === 1 && entry.scene.components[0].kind === 'kinetic';
    const kineticCount = planned.filter(kineticOnly).length;
    let accepted = planned;
    // More than half was the old line, and a four-scene plan with two kinetic scenes sat exactly on
    // it: two of four empty dark frames in a real render passed as a plan doing its job. In a plan
    // long enough to have a majority, one kinetic scene is the allowance; a second one means the
    // relation rule was read as optional.
    const tooManyKinetic = planned.length >= 3 ? kineticCount > 1 : kineticCount * 2 > planned.length;
    if (planned.length > 1 && tooManyKinetic) {
        logger.warn(
            `scenes plan drew ${kineticCount}/${planned.length} scenes as kinetic only; asking again with the relation rule`
        );
        // Bounded to one concurrency batch: the composition runs inside a request budget, and a
        // nine-scene plan re-asked in full would add four call rounds on top of the plan that is
        // already there. The cap keeps the retry inside the budget it has.
        const retryCap = input.concurrency ?? PLANNER_CONCURRENCY;
        const retryIds = new Set(
            planned
                .filter(kineticOnly)
                .slice(0, retryCap)
                .map((entry) => entry.scene.id)
        );
        if (retryIds.size < kineticCount) {
            logger.info(
                `scenes plan kinetic retry covers ${retryIds.size}/${kineticCount} kinetic scenes; the rest keep their answer`
            );
        }
        const byId = new Map(planned.map((entry) => [entry.scene.id, entry]));
        // The re-ask improves a plan; it must never cost the plan we already have. The pass runs
        // inside a request budget, and on 2026-12-16 a re-ask that overran it threw away a plan that
        // had already validated, so the advertisement stored nothing and the route reported that no
        // plan was produced. Bounding the re-ask here keeps the first plan whenever the improvement
        // is late.
        const retried = await withRetryDeadline(
            mapWithConcurrency(
            input.scenes,
            input.concurrency ?? PLANNER_CONCURRENCY,
            (scene) => {
                const entry = byId.get(scene.id);
                if (!entry || !kineticOnly(entry) || !retryIds.has(scene.id)) return Promise.resolve(entry);
                return planScene({
                    scene,
                    topic: input.topic,
                    style: input.style,
                    look: input.look,
                    onVideoText: input.onVideoText,
                    llm: input.llm,
                    hint: KINETIC_FLOOR_HINT,
                });
            }
            ),
            PLANNER_RETRY_BUDGET_MS,
            planned
        );
        const retriedKinetic = retried.filter((entry) => entry && kineticOnly(entry)).length;
        if (retriedKinetic < kineticCount) accepted = retried as PlannedScene[];
        logger.info(
            `scenes plan kinetic retry: ${kineticCount} -> ${retriedKinetic} of ${planned.length} kinetic only`
        );
    }
    const supplied = accepted.filter((entry) => entry.justify?.supplied).length;
    const rejected = accepted.flatMap((entry) =>
        (entry.justify?.rejected ?? []).map((detail) => `${entry.scene.id}: ${detail}`)
    );
    logger.info(
        `scenes plan justifications: supplied ${supplied}/${accepted.length}, absent ${accepted.length - supplied}, ` +
            `rejected ${rejected.length}`
    );
    for (const detail of rejected.slice(0, 6)) {
        logger.info(`scenes plan justification rejected - ${detail}`);
    }
    return accepted;
};

/** The component list is a closed set; this is what the schema accepts, for callers that check. */
export const isKnownComponentKind = (kind: string): boolean =>
    sceneComponentSchema.options.some((option) => option.shape.kind.value === kind);
