import { z } from 'zod/v3';

import {
    AD_DIRECTIONS,
    AD_LANGUAGES,
    AD_TYPOGRAPHY_PROFILES,
    AD_VISUAL_STYLES,
    MAX_KEYFRAMES_PER_LAYER,
    MAX_LAYER_Z,
    MAX_LAYERS_PER_SCENE,
    MAX_MOTION_SCENES,
    MAX_SCENE_DURATION_SECONDS,
    MAX_TEXT_LENGTH,
    MAX_WORDS_PER_LAYER,
    MIN_SCENE_DURATION_SECONDS,
    isAllowedAssetUrl,
} from './advertisements.constants';
import { MOTION_ICON_NAMES } from './motion-icons';

/**
 * A3/A4-M — the typed motion composition contract.
 *
 * The model never emits HTML, CSS or JavaScript. It emits this tree; the
 * renderer (`motion-engine.ts`) resolves it deterministically at time `t`.
 * Every array is bounded and every enum is closed, so a hostile or malformed
 * response cannot grow the worker's memory or reach an unvetted primitive.
 *
 * The schema is intentionally additive across versions: `schemaVersion`,
 * `presetLibraryVersion` and `promptVersion` travel with the document so a
 * render can be reproduced after a preset or prompt change.
 */
export const MOTION_SCHEMA_VERSION = 'motion.v1';
export const PRESET_LIBRARY_VERSION = 'presets.v1';
export const PROMPT_VERSION = 'director.v1';
export const MOTION_ENGINE_VERSION = 'engine.v1';
/** A4-M — the inspectable direction plan; kept separate from motion.v1. */
export const CREATIVE_DIRECTION_VERSION = 'direction.v1';

export const motionLayerTypeSchema = z.enum([
    'text',
    'image',
    'shape',
    'line',
    'icon',
    'background',
]);
export type MotionLayerType = z.infer<typeof motionLayerTypeSchema>;

export const motionRoleSchema = z.enum([
    'headline',
    'body',
    'label',
    'caption',
    'badge',
]);
export type MotionRole = z.infer<typeof motionRoleSchema>;

export const motionEntranceSchema = z.enum([
    'none',
    'fade',
    'rise',
    'slide-start',
    'slide-end',
    'slide-up',
    'slide-down',
    'pop',
    'scale',
    'blur',
]);
export type MotionEntrance = z.infer<typeof motionEntranceSchema>;

export const motionExitSchema = z.enum([
    'none',
    'fade',
    'sink',
    'slide-start',
    'slide-end',
    'slide-up',
    'slide-down',
    'scale',
    'blur',
]);
export type MotionExit = z.infer<typeof motionExitSchema>;

export const motionEmphasisSchema = z.enum(['none', 'pulse', 'float', 'ken-burns']);
export type MotionEmphasis = z.infer<typeof motionEmphasisSchema>;

export const motionTransitionTypeSchema = z.enum(['cut', 'fade', 'dissolve', 'slide', 'zoom', 'wipe', 'push']);
export type MotionTransitionType = z.infer<typeof motionTransitionTypeSchema>;

export const motionEasingSchema = z.enum(['linear', 'ease-in', 'ease-out', 'ease-in-out']);
export type MotionEasing = z.infer<typeof motionEasingSchema>;

export const motionPropertySchema = z.enum(['opacity', 'x', 'y', 'scale', 'rotation']);
export type MotionProperty = z.infer<typeof motionPropertySchema>;

/** Phase C - closed set of built-in vector icons for `icon` layers. */
export const motionIconSchema = z.enum(MOTION_ICON_NAMES);
export type MotionIcon = z.infer<typeof motionIconSchema>;

export const motionShapeSchema = z.enum(['circle', 'rounded', 'line', 'blob']);
export type MotionShape = z.infer<typeof motionShapeSchema>;

const objectId = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid asset reference');
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Colour must be a 6-digit hex value');
const percent = z.number().min(0).max(100);
const signedPercent = z.number().min(-100).max(100);

/**
 * A4-M — bounded, inspectable direction text. The model may explain choices,
 * but the server owns the palette values, versions and provenance so no raw
 * CSS, URL or unbounded prose can enter the composition.
 */
const directionText = (max: number) => z.string().min(1).max(max);

export const sceneDirectionSchema = z.object({
    visualFocus: directionText(300),
    narrationRelationship: directionText(300),
    sfxCue: directionText(300),
});
export type SceneDirection = z.infer<typeof sceneDirectionSchema>;

export const creativeDirectionSchema = z.object({
    version: z.literal(CREATIVE_DIRECTION_VERSION),
    visualIdentity: directionText(500),
    palette: z.object({
        colors: z.array(hexColor).min(4).max(4),
        rationale: directionText(500),
    }),
    typography: z.object({
        profile: z.enum(AD_TYPOGRAPHY_PROFILES),
        treatment: z.enum(['precision', 'guided', 'editorial']),
        rationale: directionText(500),
    }),
    composition: z.object({
        structure: directionText(500),
        backgrounds: directionText(400),
        pacing: directionText(400),
        animationLanguage: directionText(500),
    }),
    transitions: z.object({
        primary: motionTransitionTypeSchema,
        rationale: directionText(500),
    }),
    narrationRelationship: directionText(600),
    sfxPlacement: z
        .array(
            z.object({
                sceneId: z.string().min(1).max(64),
                source: z.enum(['voiceover', 'music', 'sfx']),
                cue: directionText(300),
                placement: directionText(300),
            })
        )
        .min(1)
        .max(MAX_MOTION_SCENES),
    finalInstructions: directionText(800),
    generatedBy: z.enum(['ai', 'fallback']),
    fallbackReason: directionText(500).optional(),
});
export type CreativeDirection = z.infer<typeof creativeDirectionSchema>;

/** The optional model-authored portion; all server-owned fields are omitted. */
export const creativeDirectionDraftSchema = z.object({
    visualIdentity: directionText(500).optional(),
    paletteRationale: directionText(500).optional(),
    typographyRationale: directionText(500).optional(),
    structure: directionText(500).optional(),
    backgrounds: directionText(400).optional(),
    pacing: directionText(400).optional(),
    animationLanguage: directionText(500).optional(),
    transitionRationale: directionText(500).optional(),
    narrationRelationship: directionText(600).optional(),
    sfxPlacement: z
        .array(
            z.object({
                sceneId: z.string().min(1).max(64),
                cue: directionText(300),
                placement: directionText(300),
            })
        )
        .max(MAX_MOTION_SCENES)
        .optional(),
    finalInstructions: directionText(800).optional(),
});
export type CreativeDirectionDraft = z.infer<typeof creativeDirectionDraftSchema>;

const positionSchema = z.object({
    /** Logical start offset in percent — RTL resolves this from the right. */
    x: percent,
    y: percent,
    width: z.number().min(1).max(100),
    height: z.number().min(1).max(100),
});

const layerStyleSchema = z.object({
    color: hexColor.optional(),
    background: hexColor.optional(),
    fontSize: z.number().min(8).max(200).optional(),
    fontWeight: z.union([z.literal(400), z.literal(500), z.literal(600), z.literal(700), z.literal(800)]).optional(),
    borderRadius: z.number().min(0).max(100).optional(),
    opacity: z.number().min(0).max(1).optional(),
});

const transformSchema = z.object({
    x: signedPercent.default(0),
    y: signedPercent.default(0),
    scale: z.number().min(0.1).max(3).default(1),
    rotation: z.number().min(-180).max(180).default(0),
    opacity: z.number().min(0).max(1).default(1),
});

const keyframeSchema = z.object({
    t: z.number().min(0).max(1),
    property: motionPropertySchema,
    value: z.number().min(-360).max(360),
    easing: motionEasingSchema.default('ease-in-out'),
});

export const motionLayerSchema = z
    .object({
        id: z.string().min(1).max(64),
        type: motionLayerTypeSchema,
        z: z.number().int().min(0).max(MAX_LAYER_Z),
        text: z.string().max(MAX_TEXT_LENGTH).optional(),
        role: motionRoleSchema.optional(),
        assetRef: objectId.optional(),
        assetUrl: z.string().url().max(2048).optional(),
        assetAlt: z.string().max(300).optional(),
        shape: motionShapeSchema.optional(),
        icon: motionIconSchema.optional(),
        position: positionSchema,
        style: layerStyleSchema.optional(),
        transform: transformSchema.default({}),
        entrance: motionEntranceSchema.default('fade'),
        exit: motionExitSchema.default('fade'),
        emphasis: motionEmphasisSchema.default('none'),
        keyframes: z.array(keyframeSchema).max(MAX_KEYFRAMES_PER_LAYER).default([]),
        /** Seconds into the scene before the layer appears; omitted keeps the old behaviour. */
        delaySec: z.number().min(0).max(30).optional(),
        /**
         * A text run revealed word by word, each word at its own time in the scene.
         *
         * The words are laid out by the browser inside this one box, so no two words can land on top
         * of each other however wrong an advance-width estimate is, and an RTL run reads right to
         * left by itself. Per-word x positions are what drew Arabic headline words over each other.
         */
        words: z
            .array(
                z.object({
                    text: z.string().min(1).max(MAX_TEXT_LENGTH),
                    at: z.number().min(0).max(MAX_SCENE_DURATION_SECONDS),
                    color: hexColor.optional(),
                })
            )
            .max(MAX_WORDS_PER_LAYER)
            .optional(),
    })
    .superRefine((layer, ctx) => {
        if (layer.type === 'text' && !layer.text?.trim()) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['text'], message: 'Text layers require text' });
        }
        if (layer.type === 'image') {
            if (!layer.assetRef) {
                ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['assetRef'], message: 'Image layers require an asset reference' });
            }
            if (!layer.assetUrl) {
                ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['assetUrl'], message: 'Image layers require an asset URL' });
            }
        }
        if (layer.type === 'shape' && !layer.shape) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['shape'], message: 'Shape layers require a shape primitive' });
        }
        if (layer.type === 'icon' && !layer.icon) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['icon'], message: 'Icon layers require an icon name' });
        }
        if (layer.assetUrl && !isAllowedAssetUrl(layer.assetUrl)) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['assetUrl'],
                message: 'Asset URL host is not allowlisted',
            });
        }
    });

export const motionSceneSchema = z
    .object({
        sceneId: z.string().min(1).max(64),
        sourceSectionId: z.string().min(1).max(64),
        intent: z.string().min(1).max(300),
        durationSec: z.number().min(MIN_SCENE_DURATION_SECONDS).max(MAX_SCENE_DURATION_SECONDS),
        language: z.enum(AD_LANGUAGES),
        direction: z.enum(AD_DIRECTIONS),
        layers: z.array(motionLayerSchema).min(1).max(MAX_LAYERS_PER_SCENE),
        transitionIn: z.object({
            type: motionTransitionTypeSchema.default('fade'),
            durationSec: z.number().min(0).max(2).default(0.4),
        }).default({}),
        transitionOut: z.object({
            type: motionTransitionTypeSchema.default('fade'),
            durationSec: z.number().min(0).max(2).default(0.4),
        }).default({}),
        /** A4-M — per-scene explanation of the chosen visual and sound cues. */
        directionNotes: sceneDirectionSchema.optional(),
        /**
         * The attribution line the photo in this scene has to carry, assembled by
         * the planner. Drawn small in the bottom corner so a stock photo is
         * credited on the frame itself. Absent when the scene has no stock photo,
         * or the photo the project owns needs no credit.
         */
        imageCredit: z.string().max(120).optional(),
        /**
         * The scene's term: one short label drawn on the picture, the concept the scene is about.
         * A scene-level field rather than a layer, because it is the scene's subject and not part of
         * the scene's composition; the engine decides whether it is legal to draw (see term-chip.ts).
         */
        term: z.string().trim().max(24).optional(),
        /**
         * What this scene is made of, as the director decided: a photo, a stock clip, or drawn
         * animation. Recorded rather than inferred at read time, so a scene can be explained from
         * its own row. Optional: scenes composed before the decision existed carry no medium.
         */
        medium: z.enum(['photo', 'video', 'animation']).optional(),
        /** Which library supplied the asset. Absent for animation, and for photos the project owns. */
        mediumProvider: z.enum(['own', 'unsplash', 'pexels', 'pixabay']).optional(),
    })
    .superRefine((scene, ctx) => {
        const ids = new Set<string>();
        for (const layer of scene.layers) {
            if (ids.has(layer.id)) {
                ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['layers'], message: `Duplicate layer id: ${layer.id}` });
            }
            ids.add(layer.id);
        }
    });

export type MotionLayer = z.infer<typeof motionLayerSchema>;
export type MotionScene = z.infer<typeof motionSceneSchema>;

export const motionProjectSchema = z
    .object({
        schemaVersion: z.literal(MOTION_SCHEMA_VERSION),
        presetLibraryVersion: z.literal(PRESET_LIBRARY_VERSION),
        promptVersion: z.literal(PROMPT_VERSION),
        seed: z.string().min(1).max(64),
        contentLanguage: z.enum(AD_LANGUAGES),
        direction: z.enum(AD_DIRECTIONS),
        audioAnalysisRef: z
            .object({
                totalDurationSec: z.number().min(0.1),
                durationSource: z.enum(['probe', 'fallback']),
            })
            .optional(),
        /**
         * A4-M — optional so pre-A4-M compositions keep their exact stored
         * shape (and therefore their existing compositionHash).
         */
        creativeDirection: creativeDirectionSchema.optional(),
        scenes: z.array(motionSceneSchema).min(1).max(MAX_MOTION_SCENES),
        totalDurationSec: z.number().min(0.5),
        generatedBy: z.enum(['ai', 'fallback']),
    })
    .superRefine((project, ctx) => {
        const ids = new Set<string>();
        let sum = 0;
        for (const scene of project.scenes) {
            if (ids.has(scene.sceneId)) {
                ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['scenes'], message: `Duplicate scene id: ${scene.sceneId}` });
            }
            ids.add(scene.sceneId);
            sum += scene.durationSec;
            if (scene.language !== project.contentLanguage) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['scenes'],
                    message: `Scene ${scene.sceneId} language does not match the project language`,
                });
            }
            if (scene.direction !== project.direction) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['scenes'],
                    message: `Scene ${scene.sceneId} direction does not match the project direction`,
                });
            }
        }
        if (Math.abs(sum - project.totalDurationSec) > 0.05) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['totalDurationSec'],
                message: `Scene durations sum to ${sum.toFixed(2)}s, not ${project.totalDurationSec.toFixed(2)}s`,
            });
        }
    });

export type MotionProject = z.infer<typeof motionProjectSchema>;

/**
 * The AI response contract. The wrapper (versions, seed, generatedBy) is
 * owned by the server; the model supplies scenes only.
 */
const isPlainRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

/** Host the director may use as a stand-in; the server swaps in the real asset URL. */
const DIRECTOR_IMAGE_PLACEHOLDER_URL = 'https://images.unsplash.com/placeholder';

/**
 * The model is told never to emit URLs, colours or server-owned fields, so a
 * strict parse rejected nearly every reply (image layers without an assetUrl,
 * null transitions, empty text layers) and the whole ad fell back to the
 * deterministic composition. This repairs only what the server owns or can
 * rebuild, drops layers that are unusable, and leaves the strict scene schema
 * to decide everything else. normalizeScenes still rewrites assetUrl from the
 * referenced project image and drops layers whose reference does not match.
 */
const DIRECTION_NOTE_FIELDS = ['visualFocus', 'narrationRelationship', 'sfxCue'] as const;

/** The longest note the schema accepts. Over that the note is trimmed, not refused. */
const DIRECTION_NOTE_MAX = 300;

/**
 * What a blank direction note is filled with. These are notes about a scene, not on-screen copy, so
 * a neutral sentence is a smaller loss than discarding a composition the model otherwise got right.
 * The language follows the scene's own so an Arabic ad keeps its notes in Arabic.
 */
const DIRECTION_NOTE_DEFAULTS: Record<'ar' | 'en', Record<(typeof DIRECTION_NOTE_FIELDS)[number], string>> = {
    en: {
        visualFocus: 'The scene keeps its focal element in the upper third so the caption band stays clear.',
        narrationRelationship: 'The visual states the meaning of the line without repeating it word for word.',
        sfxCue: 'A quiet sound cue marks the change on screen.',
    },
    ar: {
        visualFocus: 'المشهد يحتفظ بعنصره الأساسي في الثلث العلوي حتى تبقى مساحة الترجمة واضحة.',
        narrationRelationship: 'الصورة تعبّر عن معنى الجملة دون تكرارها حرفياً.',
        sfxCue: 'مؤثر صوتي هادئ يواكب التغيير على الشاشة.',
    },
};

const sanitizeDirectorResponse = (input: unknown): unknown => {
    if (!isPlainRecord(input) || !Array.isArray(input.scenes)) return input;
    const scenes = input.scenes
        .filter(isPlainRecord)
        .map((scene) => {
            const next: Record<string, unknown> = { ...scene };
            if (!isPlainRecord(next.transitionIn)) delete next.transitionIn;
            if (!isPlainRecord(next.transitionOut)) delete next.transitionOut;
            // A blank direction note used to reject the whole composition: the schema needs at least
            // one character in each of the three notes, and the model leaves one empty now and then.
            // Fill what is blank and trim what is over-long, so a near miss costs a sentence rather
            // than twelve scenes.
            if (isPlainRecord(next.directionNotes)) {
                const notes: Record<string, unknown> = { ...next.directionNotes };
                const language = next.language === 'en' ? 'en' : 'ar';
                for (const field of DIRECTION_NOTE_FIELDS) {
                    const value = notes[field];
                    if (typeof value !== 'string' || !value.trim()) {
                        notes[field] = DIRECTION_NOTE_DEFAULTS[language][field];
                    } else if (value.length > DIRECTION_NOTE_MAX) {
                        notes[field] = value.slice(0, DIRECTION_NOTE_MAX).trimEnd();
                    }
                }
                next.directionNotes = notes;
            }
            const layers = Array.isArray(scene.layers) ? scene.layers : [];
            next.layers = layers
                .filter(isPlainRecord)
                .map((layer, index) => {
                    const fixed: Record<string, unknown> = { ...layer, id: `layer-${index + 1}` };
                    if (fixed.type === 'image' && !fixed.assetUrl) {
                        fixed.assetUrl = DIRECTOR_IMAGE_PLACEHOLDER_URL;
                    }
                    if (fixed.type === 'shape' && !fixed.shape) fixed.shape = 'rounded';
                    // A background layer is a full-bleed wash; a partial one paints a dark panel over the photo.
                    if (fixed.type === 'background') fixed.position = { x: 0, y: 0, width: 100, height: 100 };
                    // Empty copy is refilled from the script section in normalizeScenes.
                    if (fixed.type === 'text' && !(typeof fixed.text === 'string' && fixed.text.trim())) {
                        fixed.text = '\u2026';
                    }
                    return fixed;
                })
                .filter((layer) => {
                    if (layer.type === 'image') return typeof layer.assetRef === 'string';
                    return true;
                })
                .filter((layer) => motionLayerSchema.safeParse(layer).success);
            return next;
        })
        .filter((scene) => Array.isArray(scene.layers) && scene.layers.length > 0);
    return { ...input, scenes };
};

const strictMotionDirectorResponseSchema = z.object({
    scenes: z.array(motionSceneSchema).min(1).max(MAX_MOTION_SCENES),
    creativeDirection: creativeDirectionDraftSchema.optional(),
});
export type MotionDirectorResponse = z.infer<typeof strictMotionDirectorResponseSchema>;

// The cast keeps the schema's input and output types equal, as generateValidated expects.
export const motionDirectorResponseSchema = z.preprocess(
    sanitizeDirectorResponse,
    strictMotionDirectorResponseSchema
) as unknown as z.ZodType<MotionDirectorResponse>;

export const audioAnalysisSegmentSchema = z.object({
    sceneId: z.string().min(1).max(64),
    startSec: z.number().min(0),
    endSec: z.number().min(0),
    text: z.string().max(2000),
    confidence: z.number().min(0).max(1),
    timingPrecision: z.enum(['word', 'segment', 'scene']),
});

/**
 * Where the analysis' word timings came from.
 *
 * `provider-words` are the boundaries the speech provider reported as it synthesized, `unit-offsets`
 * are arithmetic from the units the narration was built out of, `measured-alignment` is a speech
 * model's own times for the narration that was uploaded, shifted by the calibration constant stored
 * with its model and language, and `estimate` is a spread that was never measured. The distinction exists because an even 0.42s per word was read as a measurement by
 * everything downstream for a day, and a file went out with its picture three seconds behind the
 * voice while the numbers looked healthy.
 */
export const WORD_TIMING_SOURCES = [
    'provider-words',
    'unit-offsets',
    'measured-alignment',
    'estimate',
] as const;
export type WordTimingSource = (typeof WORD_TIMING_SOURCES)[number];

export const audioAnalysisSchema = z.object({
    totalDurationSec: z.number().min(0.1),
    durationSource: z.enum(['probe', 'fallback']),
    segments: z.array(audioAnalysisSegmentSchema).min(1).max(MAX_MOTION_SCENES),
    wordTimings: z
        .array(
            z.object({
                token: z.string().min(1).max(100),
                startSec: z.number().min(0),
                endSec: z.number().min(0),
            })
        )
        .max(5000)
        .optional(),
    /**
     * Absent is not neutral. Every analysis written before this field existed carried an even
     * spread, so an unlabelled analysis is an estimate and `wordTimingSourceOf` says so.
     */
    wordTimingSource: z.enum(WORD_TIMING_SOURCES).optional(),
    /**
     * How the alignment behind `wordTimings` was made, present only with `measured-alignment`. The
     * applied calibration is copied here rather than looked up later, so a stored analysis always
     * says which constant moved it and cannot be re-read against a table that has since changed.
     */
    alignment: z
        .object({
            model: z.string().min(1).max(64),
            requestedModel: z.string().min(1).max(64).optional(),
            fallbackReason: z.string().max(300).optional(),
            coverage: z.number().min(0).max(1),
            calibrationMs: z.number().min(-5000).max(5000).optional(),
            calibrationId: z.string().min(1).max(80).optional(),
            windows: z.number().int().min(0).optional(),
            failedWindows: z.number().int().min(0).optional(),
            measuredAt: z.string().min(1).max(40).optional(),
        })
        .optional(),
});
export type AudioAnalysis = z.infer<typeof audioAnalysisSchema>;

/** The label a consumer must read before it treats word timings as a measurement. */
export const wordTimingSourceOf = (
    analysis: { wordTimingSource?: WordTimingSource } | null | undefined
): WordTimingSource => analysis?.wordTimingSource ?? 'estimate';

/**
 * Parse a composition from storage or an AI response. The caller decides
 * whether a failure is a 422 (user data) or a fallback trigger (model data).
 */
export const parseMotionProject = (value: unknown) => motionProjectSchema.safeParse(value);

/**
 * A compact, stable description used for the composition hash. Sorting keys
 * makes the hash independent of object insertion order.
 */
export const stableStringify = (value: unknown): string => {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`).join(',')}}`;
};

// delaySec is optional: when set, a layer appears that many seconds into its scene.
