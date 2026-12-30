import { z } from 'zod/v3';
import { quantityBoardDecision, spokenNumbers } from './scene-numbers';

import { isAllowedAssetUrl } from './advertisements.constants';
import { themeTokensSchema } from './scene-theme';

/**
 * scenes.v1 - the animation composition contract.
 *
 * Deliberately separate from motion.v1. A motion project is a timeline of layers the old engine
 * draws; a scenes project is a list of scenes, each one a layout of typed components that are a
 * pure function of local time. Merging the two schemas would force every component to look like a
 * layer, and the whole point is that it does not.
 *
 * Cues are WORD INDEXES into the scene's own word list, never seconds: a timing change from the
 * audio analysis then moves the animation with no model call and no stale seconds.
 */
export const SCENES_SCHEMA_VERSION = 'scenes.v1';

export const SCENE_COMPONENT_KINDS = [
    'diagram',
    'cta',
    'board',
    'route',
    'scale',
    'process',
    'figure',
    'kinetic',
    'term',
    'table',
    'tree',
    'code',
    'bars',
    'stat',
    'compare',
    'error',
    'flow',
    'list',
    'paper',
    'screen',
    'notification',
    'stamp',
    'newspaper',
    'receipt',
    'terminal',
    'codeerror',
] as const;

/** The section labels the planner may use. They are the script's own section names. */
/**
 * Where a scene may play a clip from: the platform's own asset hosts, because a stock clip is stored
 * before a render uses it and the terms forbid hotlinking, plus the clip host itself so a stored
 * copy is not the only shape a plan can carry.
 */
const CLIP_HOSTS = ['cdn.pixabay.com'];
export const isClipUrl = (value: string): boolean => {
    if (isAllowedAssetUrl(value)) return true;
    try {
        const url = new URL(value);
        return url.protocol === 'https:' && CLIP_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith('.' + host));
    } catch {
        return false;
    }
};

export const SCENE_SECTIONS = ['القصة', 'المشكلة', 'السبب', 'الحل', 'إزاي تستخدمه', 'المقارنة', 'الخلاصة'] as const;

export const SCENE_MIN_SECONDS = 3;
/**
 * The longest a scene may run. Twenty was a guess from the short explainer ads, and it is shorter
 * than a real beat: on the 346s Chernobyl ad the first scene is 21.589s of narration, so the whole
 * plan failed validation, the preparation was thrown away and the render drew the un-synced plan
 * while the log said only "not drawable". A ceiling that refuses plans that were legitimately
 * planned is worse than a loose one; 30s still catches a scene that swallowed a section.
 */
export const SCENE_MAX_SECONDS = 30;
/** The shortest a closing plate may run. A plate is a card, not a scene. */
export const PLATE_MIN_SECONDS = 2;
export const MAX_SCENES = 40;
export const MAX_SCENE_WORDS = 80;
/**
 * Three beats, not two. A scene that runs eight seconds needs an arrival, a change and a landing;
 * with two slots the planner spent one on the thing and had nothing left for the rest of the scene,
 * so the frame sat still. The cap still exists: a scene is a beat sheet, not a page of components.
 */
export const MAX_COMPONENTS_PER_SCENE = 3;

const txt = (n: number) => z.string().trim().min(1).max(n);
/**
 * A cue is a WORD INDEX into the scene's own word list, never a second and never a percentage:
 * `at: 2` means the third word of this scene, and the engine turns it into a time through the
 * scene's own word timings. A value at or past `words.length` is a mistake in the plan, not
 * something to clamp, so `validateScene` rejects it and the planner is asked again.
 */
const at = z.number().int().min(0).max(200);
const tone = z.enum(['good', 'bad', 'warn']);

/** How many words one kinetic row may hold. The caller that builds a row reads this, never a literal. */
import { KINETIC_WORD_CAP } from './advertisement-limits';
export const KINETIC_MAX_WORDS = KINETIC_WORD_CAP;

const kineticProps = z.object({
    words: z.array(z.object({ text: txt(24), at, accent: z.boolean().optional() })).min(1).max(KINETIC_MAX_WORDS),
    size: z.number().min(36).max(170).default(84),
    /** A short label above the punch line. Muted and small; it names the subject, not the sentence. */
    kicker: txt(28).optional(),
    /** Paint the marker stroke under the accent word. Absent means yes; false is how a plan opts out. */
    marker: z.boolean().optional(),
});
const tableProps = z.object({
    title: txt(20),
    total: z.number().int().min(10).max(1e9),
    enterAt: at,
    scanFrom: at,
    scanTo: at,
    finalStat: z.object({ value: txt(16), label: txt(40) }),
});
const treeProps = z.object({
    query: txt(32),
    drawAt: at,
    searchAt: at,
    path: z.tuple([z.literal(0), z.number().int().min(1).max(3), z.number().int().min(4).max(9)]),
    statValue: txt(14),
    statLabel: txt(30),
});
const codeProps = z.object({
    typeFrom: at,
    typeTo: at,
    lines: z
        .array(z.array(z.tuple([z.string().min(1).max(40), z.enum(['kw', 'fn', 'id', 'pl'])])).min(1).max(8))
        .min(1)
        .max(5),
});
const codeErrorProps = z.object({
    /** The file name in the panel's title bar. */
    file: txt(24),
    /** The code, one array per line, each line a list of [text, token class] pieces. */
    lines: z
        .array(z.array(z.tuple([z.string().min(1).max(40), z.enum(['kw', 'fn', 'id', 'pl'])])))
        .min(1)
        .max(5),
    /** Which line throws, counting from zero. */
    failLine: z.number().int().min(0).max(4),
    /** What the machine says went wrong. */
    error: txt(70),
    /** Word index the typing starts and finishes on. */
    typeFrom: at,
    typeTo: at,
    /** Word index the line is marked and the error arrives on. */
    at,
});
const barsProps = z.object({
    growAt: at,
    // A row without a tone is a plain measurement, not a good or bad one: it draws in the
    // project's own accent instead of borrowing the semantic red or green.
    rows: z
        .array(z.object({ label: txt(24), value: z.number().positive().max(1e9), unit: txt(6), tone: tone.optional() }))
        .min(2)
        .max(4),
});
const statProps = z.object({ value: txt(14), label: txt(40), at, tone: tone.default('warn') });
const compareProps = z.object({
    // A side can carry a picture instead of a list: the same window the screen component uses, so a
    // before and after is two real captures scrolling in step rather than two sets of bullets.
    left: z.object({ title: txt(20), items: z.array(txt(30)).max(3).default([]), image: txt(40).optional(), at }),
    right: z.object({ title: txt(20), items: z.array(txt(30)).max(3).default([]), image: txt(40).optional(), at }),
    /** How far the two pictures drift, as a fraction of their own height. */
    drift: z.number().min(0).max(0.6).default(0.18),
});
const errorProps = z.object({ title: txt(28), detail: txt(40), at });
const flowProps = z.object({ steps: z.array(txt(14)).min(2).max(4), at });
const newspaperProps = z.object({
    /** The paper's name across the top. */
    masthead: txt(24),
    /** The one line the whole scene is about. */
    headline: txt(60),
    /** The line under the headline, printed smaller. */
    deck: txt(90).optional(),
    /** Column text. Left out, the page carries no body copy and the headline and rules carry it. */
    columns: z.array(txt(160)).max(3).default([]),
    /** Word index the sheet lands on. */
    at,
    /** Word index the push on the headline completes on. */
    zoomTo: at.optional(),
    /** A stamp pressed into the sheet's own bottom margin, clear of every line of type. */
    stamp: txt(16).optional(),
    stampTone: tone.default('bad'),
    stampAt: at.optional(),
});
const receiptProps = z.object({
    /** The shop's name printed across the head of the slip. */
    shop: txt(24),
    /** One printed line per item: what it was, and what it came to. */
    items: z.array(z.object({ label: txt(40), value: txt(14) })).min(1).max(6),
    /** What the slip adds up to, printed heavier under a rule. */
    total: z.object({ label: txt(20), value: txt(14) }).optional(),
    /** Small print under the total. */
    note: txt(40).optional(),
    /** Word index the first line prints on; each following line prints on the next word. */
    at,
});
const terminalProps = z.object({
    /** The window's title, shown next to the three dots. */
    title: txt(24),
    /** The command typed at the prompt, one character at a time. Latin, so it stays in the mono face. */
    command: txt(60),
    /** What the command prints, one line per narration word after the command finishes. */
    output: z.array(txt(70)).max(6).default([]),
    /** A last, dimmer line under the output. */
    note: txt(40).optional(),
    /** Word index the typing starts on. */
    at,
});
const notificationProps = z.object({
    /** The app name on the banner; its first two letters make the icon. */
    app: txt(16),
    title: txt(40),
    body: txt(90),
    at,
});
/**
 * The closing plate: the one drawn scene every ad ends on.
 *
 * The last scene used to be a caption on an empty frame, which is the least useful thing to leave a
 * viewer with. The plate is the ad's own identity - its surface, its accent, its face - carrying one
 * line of the narration and the wordmark, so the video ends on the brand rather than on a sentence.
 */
const ctaProps = z.object({
    /** The line the plate carries: the closing sentence in the narration's own words. */
    line: txt(70),
    /** The invitation under it, when the sentence has one worth setting apart. */
    action: txt(24).optional(),
    at,
});
const stampProps = z.object({
    /** The one word in the stamp. */
    text: txt(16),
    tone: tone.default('bad'),
    at,
});
const screenProps = z.object({
    /** The image key in the render's image map: the user's own screenshot. */
    query: txt(60),
    /** What the window's title bar says. */
    title: txt(40),
    /** mac: title bar with the three lights. browser: the same bar with an address pill. */
    frame: z.enum(['mac', 'browser']).default('mac'),
    at,
    /** The line the cursor crosses, in percent of the screenshot box. Absent sweeps the middle third. */
    hover: z.object({ x: z.number().min(0).max(100), y: z.number().min(0).max(100), w: z.number().min(4).max(100), h: z.number().min(2).max(100), at }).optional(),
    /** A magnifier over a region of the same screenshot: centre and radius in percent of the shot. */
    lens: z.object({ x: z.number().min(0).max(100), y: z.number().min(0).max(100), r: z.number().min(4).max(40), zoom: z.number().min(1.2).max(4).default(2.2), at }).optional(),
});
const paperProps = z.object({
    /** The quote itself: one or two printed lines. */
    text: txt(140),
    /** Who said it, printed under the line. */
    attribution: txt(40).optional(),
    /**
     * A sheet that carries a code rather than a sentence: a grid of cipher cells under the typed line.
     *
     * A film about an unsolved cipher has one picture it cannot do without, and until now the library
     * could not draw it - the zodiac plan left the cipher sheet and the Z340 scene with nothing at
     * all, and the only other medium for them was a photograph of a code, which would put photographs
     * back in a film that is drawn. The grid is deterministic: the same seed prints the same cells, so
     * a re-render is identical.
     */
    cipher: z
        .object({
            /** Rows of cells. */
            rows: z.number().int().min(3).max(8),
            /** Cells in a row. */
            cols: z.number().int().min(6).max(14),
            /** The name the sentence gives the code, printed under the sheet. */
            label: txt(16).optional(),
            /** Fixes the cells; two plans with the same seed draw the same sheet. */
            seed: z.number().int().min(0).max(9999).default(0),
        })
        .optional(),
    /** Word index the sheet lands on. */
    at,
    /** Word index the typing finishes on. */
    typeTo: at,
});
const listProps = z.object({
    title: txt(24),
    items: z.array(txt(28)).min(2).max(6),
    highlight: z.number().int().min(0).max(5),
    highlightAt: at,
    enterAt: at,
    /** What was typed into the search field above the list. */
    search: txt(24).optional(),
    /** Scroll the rows inside the panel, so a list longer than the panel reads as a real list. */
    scroll: z.boolean().default(false),
});

/**
 * The board: a relation the sentence states, drawn from the sentence's own words.
 *
 * Every kind before this one was a document or a type treatment, so a narration that states
 * relations - a place, a time, a figure, a change, a cause - matched none of them and the scene came
 * out as type on a ground. A board names the relation and carries the sentence's own arguments: the
 * place and where it is, the date, the figure and what is being counted, the two sides of the change,
 * the cause and its effect. The planner chooses the relation and never a component: what a place
 * looks like is the platform's decision, which is why one board can serve every topic.
 */
/**
 * A number the planner may write as a string.
 *
 * A board's figure, its year and its coordinates are numbers, and a model answering in JSON writes
 * them as strings often enough to matter ("140000", "1945"). Strict numbers turned those answers
 * into a schema rejection, the scene was planned again, and the honest-looking end of that road is a
 * kinetic scene: the one outcome the board exists to prevent. Coercion accepts both, and NaN from a
 * word fails the range check like any other bad number.
 */
/**
 * A number written as a string, with the two coercions that lie kept out.
 *
 * `z.coerce.number()` turns "" and null into 0 and true into 1, so a board could draw a confident
 * zero nobody said - the exact failure the board rules exist to prevent. Empty, null and booleans
 * are rejected instead, and a grouped figure ("1,650") is read as the number it is.
 */
const numberish = (min: number, max: number, integer: boolean) =>
    z.preprocess(
        (raw) => {
            if (typeof raw === 'number') return Number.isFinite(raw) ? raw : undefined;
            if (typeof raw !== 'string') return undefined;
            const trimmed = raw.trim();
            if (!trimmed) return undefined;
            const normalised = trimmed
                .replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
                .replace(/[,\u066C\s]/g, '');
            if (!/^-?\d+(\.\d+)?$/.test(normalised)) return undefined;
            return Number(normalised);
        },
        integer ? z.number().int().min(min).max(max) : z.number().min(min).max(max)
    );

const num = (min: number, max: number) => numberish(min, max, false);
const int = (min: number, max: number) => numberish(min, max, true);

const boardProps = z.discriminatedUnion('relation', [
    z.object({
        relation: z.literal('place'),
        at,
        /** The place, in the narration's own words. */
        place: txt(48),
        /** A second line from the narration: the event, or when it happened. */
        detail: txt(60).optional(),
        lat: num(-90, 90),
        lon: num(-180, 180),
    }),
    z.object({
        // A framed portrait with the name beneath it, for the two-panel composition: the card is the
        // fixed half and the explanation takes the rest of the width.
        relation: z.literal('portrait'),
        at,
        /** The person's name, in the sentence's own words. */
        name: txt(40),
        /** The licence credit, when the picture is a photograph rather than a drawing. */
        credit: txt(120).optional(),
        /** A licensed photograph, when the lookup found one whose licence allows this use. */
        image: txt(400).optional(),
    }),
    z.object({
        relation: z.literal('time'),
        at,
        /** What the timeline is about, in the narration's words. */
        label: txt(40),
        /** The date as the narration says it, drawn on the mark. */
        date: txt(40),
        /** The year the cursor lands on. */
        year: int(-4000, 2200),
        /** Where the rule starts, so the cursor visibly travels. */
        fromYear: int(-4000, 2200).optional(),
    }),
    z.object({
        relation: z.literal('quantity'),
        at,
        value: num(0, 1e12),
        unit: txt(16).optional(),
        /** What is being counted, in the narration's words. */
        noun: txt(40),
        /**
         * The digits exactly as the scene's caption writes them, when the caption states the number.
         * The board copies them instead of formatting the value, so one number is never printed in
         * two numeral systems in the same frame.
         */
        digits: txt(12).optional(),
    }),
    z.object({
        relation: z.literal('change'),
        at,
        before: txt(48),
        after: txt(48),
    }),
    z.object({
        relation: z.literal('cause'),
        at,
        cause: txt(48),
        effect: txt(48),
    }),
]);

/**
 * The process: a mechanism the sentence names, drawn as the mechanism rather than as a symbol.
 *
 * A board says what shape a sentence has; a process says how the thing works. Fission drawn as a
 * nucleus splitting and its neutrons starting the next split is convincing because it is correct,
 * and it needs no caption to be read. The planner names the process and the narration's own word
 * for it; what a chain reaction looks like is the platform's decision.
 */
const processProps = z.discriminatedUnion('relation', [
    z.object({
        relation: z.literal('fission'),
        at,
        /** The narration's own word for it. */
        label: txt(40),
        /** How many generations split. Three is a chain; two is a single split. */
        generations: z.number().int().min(2).max(3).default(3),
    }),
    z.object({
        relation: z.literal('explosion'),
        at,
        label: txt(40),
    }),
]);

/**
 * The parts a figure may be composed from. A part is a reusable drawing: written once, used by every
 * sentence that names it, and the list grows by addition rather than by rebuilding the engine. The
 * model composes a scene out of these and never invents geometry, so what it returns is a
 * composition the platform already knows how to draw.
 */
export const FIGURE_PARTS = [
    'flag',
    'pyramid',
    'person',
    'city',
    'atom',
    'mushroom',
    'reactor',
    'planet',
    'stars',
    'book',
    'pin',
    'chart',
    'arrow',
    // The wave a sentence about light describes, with one wavelength marked between two crests.
    'wave',
] as const;

export type FigurePart = (typeof FIGURE_PARTS)[number];

const figurePartProps = z.object({
    part: z.enum(FIGURE_PARTS),
    at,
    /** The sentence's own words for this part, shown under it. A part with no data in it is decoration. */
    label: txt(40).optional(),
    /** Only for the flag: which nation's flag. Without it the part draws a plain banner, never a guess. */
    country: txt(8).optional(),
    x: z.number().min(0).max(100).optional(),
    y: z.number().min(0).max(100).optional(),
    scale: z.number().min(0.2).max(1.4).optional(),
    /** A colour ROLE, never a hex: the identity still decides what the frame looks like. */
    tone: z.enum(['accent', 'text', 'muted', 'surface']).optional(),
});

const figureProps = z.object({
    at,
    parts: z.array(figurePartProps).min(1).max(3),
    caption: txt(60).optional(),
});

/**
 * The term chip: one short label on the picture, the concept the scene is about.
 *
 * Its own component kind rather than a caption, because the reference frame carries a chip with the
 * captions off, and because the caption is the narration's words while the chip is the subject. One
 * short word or a name: a chip is a label, and a label that needs a sentence is a caption.
 */
const termProps = z.object({
    text: txt(24),
});

/**
 * The route: a thing travelling from one place to another.
 *
 * The relation the plan could not draw. "البلوكات دي بتتسحب على منحازر" names no noun the figure
 * palette knows, and no number a board can hold, so the scene arrived empty and refused the film
 * twice. What the sentence does carry is movement along a path, and that is what this draws: a slope
 * across the frame with the sentence's own thing travelling along it, one item per beat.
 */
const routeProps = z.object({
    at,
    /** The sentence's own word for the thing that moves. A route with no word for it is a line. */
    label: txt(40).optional(),
    /** How many travel. Each one arrives on its own beat, so the picture moves while the voice does. */
    items: z.number().int().min(2).max(8).default(4),
    /** Which way they go: up an incline, down it, or across the frame. */
    direction: z.enum(['up', 'down', 'across']).default('up'),
});

/**
 * A scale: the subject drawn against something the viewer already knows the size of.
 *
 * A quantity that is a magnitude - a weight, a height, a distance, a span of time - is not a number on a
 * board. It is the thing beside a reference, so the viewer feels the size instead of reading it. The
 * number is an annotation on the drawing when there is one, never the drawing.
 */
const scaleProps = z.object({
    at,
    /** What is being measured. A part the engine draws, or nothing and the sentence carries it. */
    subject: txt(24).default('block'),
    /** What it is measured against: a person is the reference every viewer already knows. */
    reference: z.enum(['person', 'city']).default('person'),
    /** How many times the reference the subject is, when the sentence states it. */
    ratio: z.number().min(1).max(40).default(4),
    /** The sentence's own number, drawn as an annotation on the dimension line. */
    value: z.number().optional(),
    unit: txt(16).optional(),
    label: txt(40).optional(),
});

const component = <K extends (typeof SCENE_COMPONENT_KINDS)[number], P extends z.ZodTypeAny>(kind: K, props: P) =>
    z.object({ kind: z.literal(kind), props });

/**
 * A diagram is the sentence drawn from primitives, not a named illustration.
 *
 * The vocabulary of fixed components could not draw "the atmosphere works like a prism": it had no
 * prism, and what it drew instead was a card of words. Six primitives - a triangle, a circle, a line,
 * an arrow, a band of colour and a wave - composed by the planner cover a science script better than
 * forty fixed components, because the shapes are chosen for the sentence rather than pasted near it.
 * Coordinates are the stage's own: x runs 0-300 and y runs 0-100, so a shape is placed by where it
 * belongs relative to the others.
 */
const diagramShape = z
    .object({
        shape: z.enum(['triangle', 'circle', 'line', 'beam', 'arrow', 'fan', 'band', 'wave']),
        x: z.number().optional(),
        y: z.number().optional(),
        size: z.number().min(1).max(120).optional(),
        from: z.tuple([z.number(), z.number()]).optional(),
        to: z.union([z.tuple([z.number(), z.number()]), z.array(z.tuple([z.number(), z.number()]))]).optional(),
        color: z.string().optional(),
        colors: z.array(z.string()).max(12).optional(),
        width: z.number().min(0.5).max(12).optional(),
        fill: z.string().optional(),
        w: z.number().optional(),
        h: z.number().optional(),
        amp: z.number().optional(),
    })
    .passthrough();

const diagramProps = z
    .object({
        shapes: z.array(diagramShape).min(1).max(14),
        caption: z.string().max(80).optional(),
    })
    .passthrough();

export const sceneComponentSchema = z.discriminatedUnion('kind', [
    component('cta', ctaProps),
    component('board', boardProps),
    component('route', routeProps),
    component('scale', scaleProps),
    component('process', processProps),
    component('figure', figureProps),
    component('kinetic', kineticProps),
    component('term', termProps),
    component('table', tableProps),
    component('tree', treeProps),
    component('code', codeProps),
    component('bars', barsProps),
    component('stat', statProps),
    component('compare', compareProps),
    component('error', errorProps),
    component('flow', flowProps),
    component('list', listProps),
    component('paper', paperProps),
    component('screen', screenProps),
    component('notification', notificationProps),
    component('stamp', stampProps),
    component('newspaper', newspaperProps),
    component('receipt', receiptProps),
    component('terminal', terminalProps),
    component('codeerror', codeErrorProps),
    component('diagram', diagramProps),
]);

/** A word with its measured timing. The segmenter fills these from the audio analysis. */
export const sceneWordSchema = z.tuple([txt(30), z.number().min(0), z.number().min(0)]);

export const sceneSchema = z
    .object({
        id: txt(24),
        section: z.enum(SCENE_SECTIONS),
        start: z.number().min(0),
        end: z.number().min(1),
        narration: txt(300),
        words: z.array(sceneWordSchema).min(1).max(MAX_SCENE_WORDS),
        // Empty is legal: a scene with the on-video word layer turned off can be a photograph and a
        // caption, and refusing it here made the preparation throw instead of drawing the picture.
        components: z.array(sceneComponentSchema).max(MAX_COMPONENTS_PER_SCENE),
        /**
         * The shot the composer chose for this scene's sentence: an image, a clip, a composed
         * animation, or the sentence set as words. Recorded on the scene rather than derived, so the
         * plan can be read back sentence by sentence and a film that collapsed to one beat says so.
         */
        beat: z.enum(['image', 'video', 'animation', 'type']).optional(),
        /** Hybrid style only, on story or summary scenes. Never on a diagram scene. */
        backdrop: z
            .object({
                query: txt(60),
                dim: z.number().min(0.55).max(0.9).default(0.72),
                /** The source line drawn at the bottom of the frame. Set by the platform from the photo's own record, never by the planner. */
                credit: txt(120).optional(),
                /**
                 * A stock clip played behind the scene instead of the still photo, which stays as the
                 * fallback if the clip never loads. Only the clip host the platform stores from is
                 * accepted, and only over https: a plan cannot point a render at an arbitrary server.
                 */
                clipUrl: z
                    .string()
                    .trim()
                    .max(2048)
                    .refine(isClipUrl, 'a clip must be an https URL on the stock clip host')
                    .optional(),
            })
            .optional(),
    })
    .refine(
        (scene) => {
            const length = scene.end - scene.start;
            if (length > SCENE_MAX_SECONDS) return false;
            // The closing plate is a brand card and nothing else: two words and a mark read in a
            // second, and holding the planner's three-second floor for it meant a video whose last
            // beat was short simply ended on nothing. Only a scene that is a plate may be shorter.
            const plateOnly = scene.components.length === 1 && scene.components[0].kind === 'cta';
            return length >= (plateOnly ? PLATE_MIN_SECONDS : SCENE_MIN_SECONDS);
        },
        { message: `scene duration must be ${SCENE_MIN_SECONDS}-${SCENE_MAX_SECONDS}s (a closing plate may be ${PLATE_MIN_SECONDS}s)` }
    );

/**
 * The theme is a project-level choice, not a constant: each channel renders in its own identity.
 * The engine draws only from the variables this resolves to, so a channel fills the tokens once.
 */
export { themeTokensSchema as sceneThemeSchema };

export const scenesProjectSchema = z.object({
    version: z.literal(SCENES_SCHEMA_VERSION),
    // The rules that chose what each scene draws, as they stood when this plan was made. A plan is an
    // input with a vintage: shapes are emitted here and stored, so a rule added later cannot reach a
    // film already planned, and a film is judged by the rules it was made under.
    rulesVersion: z.string().optional(),
    /**
     * The kind of film this plan was made for, so the drawing rules travel with the plan: a narrative
     * teaser may only draw where its sentence states a relation, and an explainer may draw anywhere.
     */
    kind: z.enum(['narrative', 'explainer', 'promo']).optional(),
    language: z.enum(['ar', 'en']),
    direction: z.enum(['rtl', 'ltr']),
    topic: txt(60),
    theme: themeTokensSchema,
    scenes: z.array(sceneSchema).min(1).max(MAX_SCENES),
    // A chunk of a longer video draws part of a project, and the counter has to say which part of
    // the whole it is: the offset is how many scenes came before this chunk and the total is how
    // many the whole video has. Both absent, the project is whole and counts itself.
    sceneOffset: z.number().int().min(0).optional(),
    sceneTotal: z.number().int().min(1).optional(),
    /**
     * What the narration is about emotionally, read from its own words when the project is built.
     * The engine draws at this energy: a mournful scene pushes and enters slowly, a bright one
     * snaps. Optional, because a project built before the register existed must still draw.
     */
    register: z.enum(['mournful', 'tense', 'clinical', 'bright', 'neutral']).optional(),
    /**
     * What each scene was drawn as, in order: figure, board, process, kinetic, or one of the older
     * kinds. Recorded so a batch that looks wrong can be read from the record instead of from twenty
     * frames, and so a fallback is visible as a fallback rather than as a choice.
     */
    scenePaths: z.array(txt(24)).optional(),
});

export type ScenesProject = z.infer<typeof scenesProjectSchema>;
export type Scene = z.infer<typeof sceneSchema>;
export type SceneComponent = z.infer<typeof sceneComponentSchema>;

/**
 * Props whose value is a word index into the scene's own words. One list, used by the planner (to
 * label the field for the model and to derive a missing one), by the repair step and by the
 * validation below: two lists that must agree is how `zoomTo` came to be clamped by one and never
 * checked by the other, which is the dark lens this list exists to prevent.
 */
export const ANCHOR_PROPS = new Set([
    'at',
    'typeFrom',
    'typeTo',
    'zoomTo',
    'enterAt',
    'scanFrom',
    'scanTo',
    'highlightAt',
    'drawAt',
    'searchAt',
    'growAt',
]);

/**
 * The checks zod cannot express: every anchor must point at a real word of its own scene, and the
 * orderings a component's animation depends on must hold. Returned as strings so a planner retry
 * can feed them back to the model verbatim.
 */
export const validateScene = (scene: Scene): string[] => {
    const errors: string[] = [];
    const words = scene.words.length;
    const walk = (value: unknown, path: string): void => {
        if (!value || typeof value !== 'object') return;
        for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
            const childPath = `${path}.${key}`;
            const isAnchor = ANCHOR_PROPS.has(key) || key.endsWith('At');
            if (isAnchor && typeof child === 'number' && child >= words) {
                errors.push(
                    `${childPath}=${child} is outside the ${words} words of the scene (a cue is a word index into this scene's words, 0 to ${words - 1})`
                );
            }
            walk(child, childPath);
        }
    };

    scene.components.forEach((entry, index) => {
        walk(entry.props, `components[${index}].props`);
        const props = entry.props as Record<string, unknown>;
        if (entry.kind === 'table' && !((props.scanFrom as number) < (props.scanTo as number))) {
            errors.push('table.scanFrom must be before scanTo');
        }
        if (entry.kind === 'code' && !((props.typeFrom as number) < (props.typeTo as number))) {
            errors.push('code.typeFrom must be before typeTo');
        }
        if (entry.kind === 'list' && (props.highlight as number) >= (props.items as unknown[]).length) {
            errors.push('list.highlight must index an item');
        }
    });

    scene.words.forEach(([, from, to], index) => {
        if (to < from) errors.push(`word ${index} ends before it starts`);
    });
    // A quantity board that shows a number the scene never says is a frame that contradicts its own
    // caption. It is checked here, where every plan is validated before it is drawn.
    errors.push(...quantityCaptionErrors(scene));
    // One board per scene was tried and taken back out: a sentence that states two numbers - "from
    // 100 to 400" - legitimately draws two, and refusing it made a real plan fall back to the motion
    // engine. What is refused is a board whose number the sentence does not say, above.
    return errors;
};

/**
 * The longest a scene may sit with nothing new on screen after its last beat.
 *
 * His render showed the failure this measures: a fifteen second scene whose single phrase typed in
 * during the first two seconds and then held, so most of the scene was a still card. The rule is a
 * planning rule, not a schema rule, and it is deliberately kept out of validateScene: that function
 * also validates stored projects at render time, and a plan written before this rule existed must
 * still draw rather than be refused.
 */
export const MAX_PLAN_HOLD_SECONDS = 3;

/** Below this a scene cannot hold for long enough to matter, and a beat at the end would be a flash. */
export const MIN_SCENE_FOR_HOLD_SECONDS = 6;

export const planHoldErrors = (scene: Scene): string[] => {
    const span = scene.end - scene.start;
    if (span <= MIN_SCENE_FOR_HOLD_SECONDS) return [];
    let last = -1;
    const walk = (value: unknown): void => {
        if (!value || typeof value !== 'object') return;
        for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
            if ((ANCHOR_PROPS.has(key) || key.endsWith('At')) && typeof child === 'number') last = Math.max(last, child);
            walk(child);
        }
    };
    scene.components.forEach((entry) => walk(entry.props));
    const cue = scene.words[Math.min(Math.max(0, last), scene.words.length - 1)];
    if (!cue) return [];
    const cueAt = cue[1];
    const hold = Number((scene.end - cueAt).toFixed(1));
    if (hold <= MAX_PLAN_HOLD_SECONDS) return [];
    return [
        `the last beat is cued at word ${Math.min(Math.max(0, last), scene.words.length - 1)} (${cueAt.toFixed(1)}s) and the scene runs to ${scene.end.toFixed(1)}s: ${hold}s with nothing new after it, and at most ${MAX_PLAN_HOLD_SECONDS}s is allowed. Spread the beats across the whole scene, or add one.`,
    ];
};

/**
 * A figure has to fill the frame and move. These two rules are the mechanical answer to "three blobs
 * on a dark ground": a figure made of one small part, or one whose every element is already on
 * screen in the first second, is the failure that was rejected by eye twice, and it should be
 * impossible to ship rather than merely unlikely to happen.
 *
 * Like the hold rule, this is a planning rule and stays out of validateScene, which also runs over
 * stored projects at render time.
 */
export const MIN_FIGURE_AREA = 0.2;

/**
 * How much of a part another part may cover before the figure is a pile.
 *
 * Set from the frame, not from what the current plans happen to do: at a quarter covered the shape
 * underneath stops reading as its own thing, and the sky film's planet over the stars disc measured
 * 43% of the smaller box, which is the overlap Ali pointed at. A rule tuned until the existing plans
 * passed would have rubber-stamped that picture.
 */
export const MAX_FIGURE_PART_OVERLAP = 0.25;
export const MIN_FIGURE_MOVE_SECONDS = 1;

/**
 * What a part covers of the frame, from its nominal footprint and the scale it was placed at.
 *
 * One number, two consumers: the planner's coverage rule and the engine's drawing (which used to
 * carry its own literal 0.45). Raised from 0.45 to 0.62, then to 0.8, on 17 Dec because the drawing
 * read as a small icon in a large plate on a phone and Ali asked for it larger in his own words,
 * "the current size will not suit YouTube". 0.8 is the point where the part fills its 16:9 plate
 * rather than sitting inside it; the plate's own size is set by the scene column, which the chrome
 * above and the caption band below bound, so this is the lever that changes how big the drawing
 * reads on the picture.
 */
export const FIGURE_PART_FOOTPRINT = 0.8;

/**
 * The footprint a part is drawn at when the figure has `count` parts.
 *
 * One part fills the frame; n parts share it, so the size falls as 1/sqrt(n). A single global 0.8
 * was a regression the moment a figure had two parts: two boxes of 64 units of a 100-unit frame
 * cannot be placed without at least 28 units of overlap, which the repair's own allowance forbids,
 * so every multi-part figure was refused, and three parts drew as a 100.7% pile. 0.8 for one part,
 * 0.57 for two and 0.46 for three are the sizes at which a legal placement exists.
 */
export const figurePartFootprint = (count: number): number =>
    FIGURE_PART_FOOTPRINT / Math.sqrt(Math.max(1, count));

/**
 * The share of the frame a figure actually covers: the UNION of its parts' boxes, not the sum.
 *
 * The sum was a truth bug. Three parts stacked on one point each contributed their own footprint,
 * so a clump reported 38.9% coverage against a 20% minimum while the area actually drawn was 12.96%,
 * and it validated. A composition that draws nothing but a pile must not pass the rule that exists
 * to stop the frame being empty.
 *
 * Counted on a 100x100 grid, which is the unit the schema already uses for part centres: exact
 * enough for a percentage, deterministic, and cheap for at most three parts.
 */
export const figureArea = (parts: ReadonlyArray<{ scale?: number; x?: number; y?: number }>): number => {
    // The footprint follows the part count, so the union the validator measures is the union the
    // engine draws: a flat 0.8 made every two-part figure geometrically impossible.
    const footprint = figurePartFootprint(parts.length);
    const boxes = parts.map((part) => {
        const scale = typeof part.scale === 'number' ? part.scale : 0.8;
        const half = 50 * footprint * scale;
        const x = typeof part.x === 'number' ? part.x : 50;
        const y = typeof part.y === 'number' ? part.y : 50;
        // Clipped to the frame: the share of the picture a part covers, not the share of its own
        // imaginary plane that hangs off the edge.
        return {
            left: Math.max(0, x - half),
            right: Math.min(100, x + half),
            top: Math.max(0, y - half),
            bottom: Math.min(100, y + half),
        };
    });
    type Box = (typeof boxes)[number];
    const area = (box: Box) => Math.max(0, box.right - box.left) * Math.max(0, box.bottom - box.top);
    const intersect = (a: Box, b: Box): Box => ({
        left: Math.max(a.left, b.left),
        right: Math.min(a.right, b.right),
        top: Math.max(a.top, b.top),
        bottom: Math.min(a.bottom, b.bottom),
    });
    // Union of at most three rectangles by inclusion-exclusion: exact, no grid bias, and a stack of
    // parts counts once however many times it is written.
    let total = 0;
    for (let i = 0; i < boxes.length; i += 1) total += area(boxes[i]);
    for (let i = 0; i < boxes.length; i += 1) {
        for (let j = i + 1; j < boxes.length; j += 1) total -= area(intersect(boxes[i], boxes[j]));
    }
    if (boxes.length >= 3) {
        for (let i = 0; i < boxes.length; i += 1) {
            for (let j = i + 1; j < boxes.length; j += 1) {
                for (let k = j + 1; k < boxes.length; k += 1) total += area(intersect(intersect(boxes[i], boxes[j]), boxes[k]));
            }
        }
    }
    return Math.max(0, Math.min(1, total / 10000));
};

/**
 * A number on the frame has to say what it counts.
 *
 * A quantity board draws its shape, its unit, its noun and a bar; with no noun the only thing before
 * its cue is a small glyph and an empty track, and the scene opens on what looks like an empty card.
 * On 17 Dec a film's second scene opened with 0.27% of the frame drawn for that reason. The rule is a
 * planning rule: a stored plan written before it existed must still draw, so it stays out of
 * validateScene and the planner answers it with a bounded retry, then the scene falls back to its own
 * words if the noun never comes.
 */
export const quantityBoardErrors = (scene: Scene): string[] => {
    const errors: string[] = [];
    scene.components.forEach((entry, index) => {
        if (entry.kind !== 'board') return;
        const props = entry.props as { relation?: unknown; value?: unknown; noun?: unknown; unit?: unknown };
        const relation = String(props.relation ?? '');
        if (relation !== 'quantity' && relation !== 'n') return;
        if (typeof props.value !== 'number') return;
        const noun = String(props.noun ?? '').trim();
        const unit = String(props.unit ?? '').trim();
        if (noun.length > 0) return;
        errors.push(
            `components.${index} is a number board with no noun: name what the number counts, in the narration's own words (unit "${unit || 'none'}" is not a name for the thing)`
        );
    });
    return errors;
};

/** The sentence's own words, as one line, for the number parse to read. */
const sceneText = (scene: Scene): string => scene.words.map((word) => String(word[0] ?? '')).join(' ');

/**
 * A scene shows the number it speaks.
 *
 * A quantity board carries a value the narration states, and the caption is the narration's own
 * words. When the two disagree, the frame says two different things about the same quantity at the
 * same moment: on 18 Dec a film carried "700" as a figure and "450" in its caption, in one frame,
 * about the same light. Neither number was the bug - the plan drawing a board whose number belongs
 * to the neighbouring scene was - so a board whose value the scene never says is refused here,
 * naming both, rather than drawn.
 *
 * Only a proven conflict is refused. The parse understands Arabic-Indic digits, multiplier words and
 * spoken fractions, and when it cannot decide it says so; a board in a scene it cannot read is kept,
 * because a figure that disappears without a word is worse than one that may not belong.
 */
export const quantityCaptionErrors = (scene: Scene): string[] => {
    const errors: string[] = [];
    const text = sceneText(scene);
    scene.components.forEach((entry, index) => {
        if (entry.kind !== 'board') return;
        const props = entry.props as { relation?: unknown; value?: unknown; unit?: unknown };
        const relation = String(props.relation ?? '');
        if (relation !== 'quantity' && relation !== 'n') return;
        if (typeof props.value !== 'number') return;
        if (quantityBoardDecision(text, props.value) !== 'drop') return;
        const unit = String(props.unit ?? '').trim();
        const said = spokenNumbers(text).values.join(', ');
        errors.push(
            `components.${index} draws ${props.value}${unit ? ' ' + unit : ''}, a number this scene never says (it says ${said}): a scene shows the number it speaks`
        );
    });
    return errors;
};

export const figurePlanErrors = (scene: Scene): string[] => {
    const errors: string[] = [];
    scene.components.forEach((entry, index) => {
        if (entry.kind !== 'figure') return;
        const props = entry.props as { parts: { at: number; scale?: number; x?: number; y?: number }[]; at: number };
        const footprint = figurePartFootprint(props.parts.length);
        props.parts.forEach((part, partIndex) => {
            const scale = typeof part.scale === 'number' ? part.scale : 0.8;
            const half = 50 * footprint * scale;
            const x = typeof part.x === 'number' ? part.x : 50;
            const y = typeof part.y === 'number' ? part.y : 50;
            if (x - half < 0 || x + half > 100 || y - half < 0 || y + half > 100) {
                errors.push(
                    `components.${index} figure part ${partIndex} at (${x}, ${y}) with scale ${scale} runs past the frame: keep the whole part inside 0-100 in both directions`
                );
            }
        });
        const area = figureArea(props.parts);
        if (area < MIN_FIGURE_AREA) {
            errors.push(
                `components.${index} figure covers ${(area * 100).toFixed(0)}% of the frame (parts and scales too small): at least ${MIN_FIGURE_AREA * 100}% is required, so raise the scale or add a part`
            );
        }
        // Two parts drawn on top of each other are one shape, not a figure: the validator checked the
        // frame edges and the coverage floor and never whether the parts sit on each other, so a plan
        // that placed every part at the same point passed and drew a pile. The limit is set from what
        // the frame can show: a quarter of the smaller part covered is already a part the viewer
        // cannot read, and the sky film's 43% was the one Ali pointed at.
        const boxes = props.parts.map((part) => {
            const scale = typeof part.scale === 'number' ? part.scale : 0.8;
            const half = 50 * footprint * scale;
            const x = typeof part.x === 'number' ? part.x : 50;
            const y = typeof part.y === 'number' ? part.y : 50;
            return { left: x - half, right: x + half, top: y - half, bottom: y + half, area: (2 * half) ** 2 };
        });
        for (let a = 0; a < boxes.length; a += 1) {
            for (let b = a + 1; b < boxes.length; b += 1) {
                const overlapWidth = Math.min(boxes[a].right, boxes[b].right) - Math.max(boxes[a].left, boxes[b].left);
                const overlapHeight = Math.min(boxes[a].bottom, boxes[b].bottom) - Math.max(boxes[a].top, boxes[b].top);
                if (overlapWidth <= 0 || overlapHeight <= 0) continue;
                const smaller = Math.min(boxes[a].area, boxes[b].area);
                const share = smaller > 0 ? (overlapWidth * overlapHeight) / smaller : 1;
                if (share > MAX_FIGURE_PART_OVERLAP) {
                    errors.push(
                        `components.${index} figure parts ${a} and ${b} overlap by ${(share * 100).toFixed(0)}% of the smaller one: at most ${MAX_FIGURE_PART_OVERLAP * 100}% is allowed, so move them apart or drop one`
                    );
                }
            }
        }
        const moves = props.parts.some((part) => {
            const word = scene.words[Math.min(Math.max(0, part.at), scene.words.length - 1)];
            return word ? word[1] - scene.start >= MIN_FIGURE_MOVE_SECONDS : false;
        });
        if (!moves) {
            errors.push(
                `components.${index} figure is fully on screen in its first second: at least one part must be cued at a word ${MIN_FIGURE_MOVE_SECONDS}s or more into the scene, so something arrives after the frame is already there`
            );
        }
    });
    return errors;
};

/** Validate a whole plan: the schema, then every scene's cross-field rules. */
/**
 * Figure geometry, clamped before any validation sees it.
 *
 * A part's x and y are percentages of the frame and its scale is 0.2 to 1.4. The planner answers in
 * fractions often enough that a plan arrived with x 0.35 and was refused as invalid - at the gate,
 * where the plan is only being read, not drawn. A coordinate is a fact the platform owns, so it is
 * clamped on the way in: every caller gets the same repair, and no gate has to know about it.
 */
const clampFigureGeometry = (value: unknown): unknown => {
    const scenes = (value as { scenes?: unknown })?.scenes;
    if (!Array.isArray(scenes)) return value;
    const clamp = (n: unknown, low: number, high: number, fallback: number): number => {
        const parsed = typeof n === 'number' && Number.isFinite(n) ? n : fallback;
        return Math.min(high, Math.max(low, parsed));
    };
    return {
        ...(value as Record<string, unknown>),
        scenes: scenes.map((scene) => {
            const components = (scene as { components?: unknown })?.components;
            if (!Array.isArray(components)) return scene;
            return {
                ...(scene as Record<string, unknown>),
                components: components.map((component) => {
                    const entry = component as { kind?: string; props?: Record<string, unknown> };
                    if (entry?.kind !== 'figure') return component;
                    const parts = entry.props?.parts;
                    if (!Array.isArray(parts)) return component;
                    return {
                        ...entry,
                        props: {
                            ...entry.props,
                            parts: parts.map((part) => ({
                                ...(part as Record<string, unknown>),
                                x: clamp((part as { x?: unknown }).x, 0, 100, 50),
                                y: clamp((part as { y?: unknown }).y, 0, 100, 50),
                                scale: clamp((part as { scale?: unknown }).scale, 0.2, 1.4, 0.8),
                            })),
                        },
                    };
                }),
            };
        }),
    };
};

export const validateScenesProject = (value: unknown): { ok: true; project: ScenesProject } | { ok: false; errors: string[] } => {
    const parsed = scenesProjectSchema.safeParse(clampFigureGeometry(value));
    if (!parsed.success) {
        return {
            ok: false,
            errors: parsed.error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`),
        };
    }
    const errors: string[] = [];
    parsed.data.scenes.forEach((scene, index) => {
        errors.push(...validateScene(scene).map((error) => `scenes[${index}]: ${error}`));
    });
    return errors.length ? { ok: false, errors } : { ok: true, project: parsed.data };
};
