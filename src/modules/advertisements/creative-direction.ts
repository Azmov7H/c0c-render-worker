import type {
    CreativeDirection,
    MotionEmphasis,
    MotionEntrance,
    MotionLayer,
    MotionProject,
    MotionTransitionType,
} from './motion.schema';
import { AD_VISUAL_STYLES, type AdVisualStyle } from './advertisements.constants';

/**
 * A4-M — the executable half of creative direction.
 *
 * The persisted direction is bounded prose plus server-owned enums. This
 * module maps it back onto the closed motion vocabulary that the engine can
 * actually render. No CSS, URL, script or unbounded preset is ever created
 * here: every output is one of the enums already accepted by `motion.schema`.
 */
type LocalizedText = { en: string; ar: string };

export interface CreativeStyleProfile {
    style: AdVisualStyle;
    palette: { background: string; accent: string; text: string; muted: string };
    typographyProfile: 'latin' | 'arabic' | 'mixed';
    typographyTreatment: 'precision' | 'guided' | 'editorial';
    transitionIn: MotionTransitionType;
    transitionOut: MotionTransitionType;
    transitionDurationSec: number;
    entrances: readonly MotionEntrance[];
    emphasis: readonly MotionEmphasis[];
    copy: {
        identity: LocalizedText;
        paletteRationale: LocalizedText;
        typographyRationale: LocalizedText;
        structure: LocalizedText;
        backgrounds: LocalizedText;
        pacing: LocalizedText;
        animationLanguage: LocalizedText;
        transitionRationale: LocalizedText;
        narrationRelationship: LocalizedText;
        sfxCue: LocalizedText;
        finalInstructions: LocalizedText;
    };
}

const baseDirectionCopy: CreativeStyleProfile['copy'] = {
    identity: { en: 'Project-specific visual identity', ar: 'هوية بصرية خاصة بالمشروع' },
    paletteRationale: { en: 'The colour system follows the project context.', ar: ' نظام الألوان يتبع سياق المشروع.' },
    typographyRationale: { en: 'Typography follows the confirmed content language.', ar: 'الخطوط تتبع لغة المحتوى المؤكدة.' },
    structure: { en: 'Each scene reveals one meaning from the script.', ar: 'كل مشهد يكشف معنى واحدًا من النص.' },
    backgrounds: { en: 'Backgrounds stay quiet behind the message.', ar: 'الخلفيات تبقى هادئة خلف الرسالة.' },
    pacing: { en: 'Timings follow the narration segments.', ar: 'التوقيتات تتبع مقاطع التعليق الصوتي.' },
    animationLanguage: { en: 'Controlled primitives only, with no raw code.', ar: 'عناصر تحكم فقط بلا أكواد خام.' },
    transitionRationale: { en: 'Transitions mark a change of scene meaning.', ar: 'الانتقالات تُظهر تغيّر معنى المشهد.' },
    narrationRelationship: { en: 'Visuals appear when the narration introduces them.', ar: 'تظهر العناصر البصرية عندما يذكرها التعليق الصوتي.' },
    sfxCue: { en: 'A restrained sound cue supports the visible change.', ar: 'مؤثر صوتي خفيف يدعم التغيّر المرئي.' },
    finalInstructions: { en: 'Keep every on-screen claim grounded in the script.', ar: 'ابقِ كل ادعاء على الشاشة مستندًا إلى النص.' },
};

const showcaseProfile: CreativeStyleProfile = {
    style: 'showcase',
    palette: { background: '#0B1220', accent: '#22D3EE', text: '#F8FAFC', muted: '#CBD5E1' },
    typographyProfile: 'latin',
    typographyTreatment: 'precision',
    transitionIn: 'slide',
    transitionOut: 'fade',
    transitionDurationSec: 0.3,
    entrances: ['rise', 'slide-start', 'scale', 'fade'],
    emphasis: ['pulse', 'float', 'none', 'ken-burns'],
    copy: {
        ...baseDirectionCopy,
        identity: { en: 'Precision-led technical showcase', ar: 'عرض تقني دقيق' },
        paletteRationale: {
            en: 'Cool cyan separates evidence from narration on a deep, stable field.',
            ar: 'الأزرق السماوي يفصل البيانات عن التعليق على خلفية عميقة ومستقرة.',
        },
        typographyRationale: {
            en: 'Compact high-contrast type keeps labels and figures readable at motion speed.',
            ar: 'خط عالي التباين يحافظ على قراءة التسميات والأرقام أثناء الحركة.',
        },
        structure: {
            en: 'Evidence-first scenes: named concept, supporting detail, then a connector.',
            ar: 'مشاهد تعتمد على الدليل: مفهوم مُسمّى، تفصيل داعم، ثم رابط بصري.',
        },
        backgrounds: {
            en: 'Deep quiet backgrounds keep diagrams and product details legible.',
            ar: 'خلفيات داكنة وهادئة تُبقي الرسوم وتفاصيل المنتج واضحة.',
        },
        pacing: {
            en: 'Short holds on evidence with faster reveals between labelled steps.',
            ar: 'ثبات قصير على الدليل مع كشف أسرع بين الخطوات المُسمّاة.',
        },
        animationLanguage: {
            en: 'Measured slides, pulses and connectors that follow narration order.',
            ar: 'انزلاقات وومضات وروابط محسوبة تتبع ترتيب التعليق.',
        },
        transitionRationale: {
            en: 'Slide transitions signal a new step without decorative movement.',
            ar: 'انتقالات الانزلاق تُشير إلى خطوة جديدة بلا حركة زخرفية.',
        },
        narrationRelationship: {
            en: 'Each named concept appears when its narration segment starts; connectors follow relational language.',
            ar: 'كل مفهوم مُسمّى يظهر عند بداية مقطعه الصوتي، والروابط تتبع العبارات الدالة على العلاقة.',
        },
        sfxCue: {
            en: 'A restrained interface tick lands with each label; music stays under the voice.',
            ar: 'نقرة واجهة خفيفة تترافق مع كل تسمية، والموسيقى تبقى تحت الصوت.',
        },
        finalInstructions: {
            en: 'Only show figures and claims that the script actually supplies.',
            ar: 'اعرض فقط الأرقام والادعاءات التي يوفرها النص فعلًا.',
        },
    },
};

const educationalProfile: CreativeStyleProfile = {
    ...showcaseProfile,
    style: 'educational',
    palette: { background: '#12213A', accent: '#FBBF24', text: '#FFFBEB', muted: '#E7D7B0' },
    typographyProfile: 'mixed',
    typographyTreatment: 'guided',
    transitionIn: 'dissolve',
    transitionOut: 'dissolve',
    transitionDurationSec: 0.42,
    entrances: ['fade', 'rise', 'blur', 'scale'],
    emphasis: ['float', 'pulse', 'none', 'ken-burns'],
    copy: {
        ...baseDirectionCopy,
        identity: { en: 'Guided learning composition', ar: 'تركيب تعليمي موجّه' },
        paletteRationale: {
            en: 'A warm accent highlights the current teaching point against a calm study field.',
            ar: 'لون دافئ يُبرز نقطة التعلّم الحالية على خلفية هادئة.',
        },
        typographyRationale: {
            en: 'A mixed profile lets key terms stay legible beside essential Latin labels.',
            ar: 'الملف المختلط يُبقي المصطلحات الأساسية مقروءة بجانب التسميات اللاتينية الضرورية.',
        },
        structure: {
            en: 'Lesson scenes: introduce the idea, show one example, then summarise it.',
            ar: 'مشاهد الدرس: عرض الفكرة، مثال واحد، ثم تلخيصها.',
        },
        backgrounds: {
            en: 'Open, uncluttered backgrounds leave room for step markers.',
            ar: 'خلفيات مفتوحة وغير مزدحمة تترك مساحة لعلامات الخطوات.',
        },
        pacing: {
            en: 'Longer holds on examples so the viewer can read before the next step.',
            ar: 'ثبات أطول على الأمثلة ليتمكن المشاهد من القراءة قبل الخطوة التالية.',
        },
        animationLanguage: {
            en: 'Soft reveals and highlights that act like a teacher pointing at the answer.',
            ar: 'كشف وإبراز ناعمان يعملان كأن المعلم يشير إلى الإجابة.',
        },
        transitionRationale: {
            en: 'Dissolves keep the lesson continuous instead of resetting attention.',
            ar: 'الانتقالات الذائبة تُبقي الدرس متصلًا بدل تشتيت الانتباه.',
        },
        narrationRelationship: {
            en: 'The current step is highlighted exactly while the narration explains it.',
            ar: 'تُبرز الخطوة الحالية تحديدًا أثناء شرح التعليق الصوتي لها.',
        },
        sfxCue: {
            en: 'A soft marker sound confirms each completed teaching step.',
            ar: 'مؤثر خفيف يؤكد اكتمال كل خطوة تعليمية.',
        },
        finalInstructions: {
            en: 'Teach one idea per scene and never add decoration that competes with it.',
            ar: 'علّم فكرة واحدة في كل مشهد ولا تضف زخرفة تنافسها.',
        },
    },
};

const cinematicProfile: CreativeStyleProfile = {
    ...showcaseProfile,
    style: 'cinematic',
    palette: { background: '#120E18', accent: '#E76F51', text: '#FFF7ED', muted: '#E7C6B4' },
    typographyProfile: 'latin',
    typographyTreatment: 'editorial',
    transitionIn: 'fade',
    transitionOut: 'dissolve',
    transitionDurationSec: 0.6,
    entrances: ['fade', 'blur', 'scale', 'slide-end'],
    emphasis: ['ken-burns', 'float', 'none', 'pulse'],
    copy: {
        ...baseDirectionCopy,
        identity: { en: 'Atmospheric cinematic composition', ar: 'تركيب سينمائي ذو أجواء' },
        paletteRationale: {
            en: 'A restrained warm accent carries mood while the dark field preserves contrast.',
            ar: 'لون دافئ مقتصد يحمل المزاج بينما تحافظ الخلفية الداكنة على التباين.',
        },
        typographyRationale: {
            en: 'Editorial type gives the brand film a deliberate, slower reading rhythm.',
            ar: 'الخط التحريري يمنح الفيلم إيقاع قراءة متعمّدًا وأبطأ.',
        },
        structure: {
            en: 'Story scenes: establish atmosphere, reveal the subject, then resolve the moment.',
            ar: 'مشاهد القصة: تأسيس الأجواء، كشف موضوع الفيلم، ثم حلّ اللحظة.',
        },
        backgrounds: {
            en: 'Layered image-led backgrounds carry the atmosphere, never generic gradients.',
            ar: 'خلفيات مبنية على الصور تحمل الأجواء، لا تدرّجات عامة.',
        },
        pacing: {
            en: 'Slow holds and longer transitions let each frame breathe with the narration.',
            ar: 'ثبات أبطأ وانتقالات أطول تترك لكل إطار مساحة مع التعليق.',
        },
        animationLanguage: {
            en: 'Soft focus, slow scale and restrained movement that serves the story beat.',
            ar: 'تركيز ناعم وتكبير بطيء وحركة مقتصدة تخدم لحظة القصة.',
        },
        transitionRationale: {
            en: 'Fade in and dissolve out preserve continuity between story beats.',
            ar: 'الظهور التدريجي والذوبان يحفظان الاستمرارية بين لحظات القصة.',
        },
        narrationRelationship: {
            en: 'The subject is revealed only when the narration gives it narrative weight.',
            ar: 'لا يُكشف الموضوع إلا عندما يمنحه التعليق وزنًا في السرد.',
        },
        sfxCue: {
            en: 'A low atmospheric bed with one deliberate accent at the story turn.',
            ar: 'طبقة أجواء منخفضة مع مؤثر واحد مقصود عند منعطف القصة.',
        },
        finalInstructions: {
            en: 'Prioritise story meaning over motion volume and keep text off the focal subject.',
            ar: 'قدّم معنى القصة على كثافة الحركة وأبقِ النص بعيدًا عن بؤرة الموضوع.',
        },
    },
};

export const STYLE_PROFILES: Record<AdVisualStyle, CreativeStyleProfile> = {
    showcase: showcaseProfile,
    educational: educationalProfile,
    cinematic: cinematicProfile,
    promotional: {
        ...showcaseProfile,
        style: 'promotional',
        palette: { background: '#1F102E', accent: '#F472B6', text: '#FFFFFF', muted: '#E9D5FF' },
        transitionIn: 'zoom',
    },
    storytelling: { ...cinematicProfile, style: 'storytelling' },
    minimalist: {
        ...showcaseProfile,
        style: 'minimalist',
        palette: { background: '#0F1F17', accent: '#34D399', text: '#F0FDF4', muted: '#BBF7D0' },
        transitionIn: 'fade',
        transitionOut: 'fade',
    },
    social: {
        ...showcaseProfile,
        style: 'social',
        transitionIn: 'zoom',
        transitionOut: 'cut',
        transitionDurationSec: 0.22,
    },
};

export const STYLE_KEYWORDS: Record<AdVisualStyle, RegExp> = {
    showcase: /technical|technology|software|api|data|platform|system|metrics|engineering|تقني|تقنية|برمج|بيانات|نظام|منصة|هندسة/iu,
    promotional: /promo|offer|discount|sale|campaign|عرض|خصم|تخفيض|حملة/iu,
    educational: /educational|learn|course|tutorial|guide|explain|lesson|تعليم|تعلم|تعلّم|دورة|شرح|دليل/iu,
    cinematic: /cinematic|film|storytelling|dramatic|brand story|سينمائي|فيلم|قصة|درامي/iu,
    minimalist: /minimal|clean|simple|بسيط|نظيف|بساطة/iu,
    social: /reels|tiktok|shorts|viral|ريلز|تيك توك|فيرال/iu,
    storytelling: /journey|narrative|story|رحلة|سرد|حكاية/iu,
};

const STYLE_TRANSITION: Record<
    MotionTransitionType,
    Pick<CreativeStyleProfile, 'transitionIn' | 'transitionOut' | 'transitionDurationSec'>
> = {
    cut: { transitionIn: 'cut', transitionOut: 'cut', transitionDurationSec: 0 },
    fade: { transitionIn: 'fade', transitionOut: 'fade', transitionDurationSec: 0.35 },
    dissolve: { transitionIn: 'dissolve', transitionOut: 'dissolve', transitionDurationSec: 0.42 },
    slide: { transitionIn: 'slide', transitionOut: 'fade', transitionDurationSec: 0.3 },
    zoom: { transitionIn: 'zoom', transitionOut: 'cut', transitionDurationSec: 0.24 },
    wipe: { transitionIn: 'wipe', transitionOut: 'fade', transitionDurationSec: 0.4 },
    push: { transitionIn: 'push', transitionOut: 'fade', transitionDurationSec: 0.4 },
};

const SCENE_TRANSITION: Record<
    MotionTransitionType,
    { type: MotionTransitionType; durationSec: number }
> = {
    cut: { type: 'cut', durationSec: 0 },
    fade: { type: 'fade', durationSec: 0.35 },
    dissolve: { type: 'dissolve', durationSec: 0.42 },
    slide: { type: 'slide', durationSec: 0.3 },
    zoom: { type: 'zoom', durationSec: 0.24 },
    wipe: { type: 'wipe', durationSec: 0.4 },
    push: { type: 'push', durationSec: 0.4 },
};

const ENTRANCE_RULES: ReadonlyArray<{ entrance: MotionEntrance; pattern: RegExp }> = [
    { entrance: 'blur', pattern: /blur|soft focus|focus|ضباب|تركيز ناعم/iu },
    { entrance: 'slide-start', pattern: /slide|انزلاق|انزلق/iu },
    { entrance: 'scale', pattern: /scale|zoom|تكبير/iu },
    { entrance: 'rise', pattern: /rise|ارتفاع|صعود/iu },
    { entrance: 'fade', pattern: /fade|reveal|ظهور|كشف/iu },
];

const EMPHASIS_RULES: ReadonlyArray<{ emphasis: MotionEmphasis; pattern: RegExp }> = [
    { emphasis: 'ken-burns', pattern: /ken[- ]?burns|slow scale|تكبير بطيء/iu },
    { emphasis: 'float', pattern: /float|طفو|طفو خفيف/iu },
    { emphasis: 'pulse', pattern: /pulse|نبض|ومض/iu },
];

const uniqueEnums = <T extends string>(values: readonly T[]): T[] => Array.from(new Set(values));

/**
 * Convert the persisted, bounded direction back into the closed style profile
 * the renderer understands. Direction prose can select a layout language and
 * entrance/emphasis presets, but it can never contribute a colour, URL or
 * custom transition that has not already passed the schema.
 */
export const resolveCreativeStyleProfile = (
    direction: CreativeDirection | undefined,
    fallback: CreativeStyleProfile = STYLE_PROFILES.showcase
): CreativeStyleProfile => {
    if (!direction) return fallback;

    const prose = [
        direction.visualIdentity,
        direction.composition.structure,
        direction.composition.backgrounds,
        direction.composition.pacing,
        direction.composition.animationLanguage,
        direction.transitions.rationale,
        direction.finalInstructions,
    ]
        .join(' ')
        .toLowerCase();

    const scores = Object.fromEntries(
        AD_VISUAL_STYLES.map((style) => [style, 0])
    ) as Record<AdVisualStyle, number>;
    for (const style of AD_VISUAL_STYLES) {
        if (STYLE_KEYWORDS[style].test(prose)) scores[style] += 2;
    }
    let best: AdVisualStyle = fallback.style;
    for (const style of AD_VISUAL_STYLES) {
        if (scores[style] > scores[best]) best = style;
    }
    const base = STYLE_PROFILES[best];

    const matchedEntrances = ENTRANCE_RULES.filter((rule) => rule.pattern.test(prose)).map(
        (rule) => rule.entrance
    );
    const entrances = uniqueEnums([
        ...(matchedEntrances.length > 0 ? matchedEntrances : []),
        ...base.entrances,
    ]).slice(0, 4);
    const matchedEmphasis = EMPHASIS_RULES.filter((rule) => rule.pattern.test(prose)).map(
        (rule) => rule.emphasis
    );
    const emphasis = uniqueEnums([
        ...(matchedEmphasis.length > 0 ? matchedEmphasis : []),
        ...base.emphasis,
    ]).slice(0, 4);

    return {
        ...base,
        style: best,
        palette: {
            background: direction.palette.colors[0],
            accent: direction.palette.colors[1],
            text: direction.palette.colors[2],
            muted: direction.palette.colors[3],
        },
        typographyProfile: direction.typography.profile,
        typographyTreatment: direction.typography.treatment,
        ...STYLE_TRANSITION[direction.transitions.primary],
        entrances,
        emphasis,
    };
};

/** Keep model-produced or persisted layers inside the direction's palette. */
export const alignLayerToPalette = (
    layer: MotionLayer,
    palette: CreativeStyleProfile['palette']
): MotionLayer => {
    if (layer.type === 'background') {
        return { ...layer, style: { ...layer.style, background: palette.background } };
    }
    if (layer.type === 'shape' || layer.type === 'line') {
        return { ...layer, style: { ...layer.style, background: palette.accent } };
    }
    if (layer.type === 'icon') {
        return { ...layer, style: { ...layer.style, color: palette.accent } };
    }
    if (layer.type === 'text') {
        return {
            ...layer,
            style: {
                ...layer.style,
                color: layer.role === 'headline' ? palette.text : palette.muted,
            },
        };
    }
    return layer;
};

const FONT_WEIGHTS: Record<
    CreativeStyleProfile['typographyTreatment'],
    { headline: 400 | 500 | 600 | 700 | 800; body: 400 | 500 | 600 | 700 | 800 }
> = {
    precision: { headline: 800, body: 500 },
    guided: { headline: 700, body: 600 },
    editorial: { headline: 600, body: 400 },
};

/**
 * The shared preview/render seam. It applies the persisted direction to the
 * stored composition without rewriting the stored document or its hash, so a
 * queued render and the user's preview cannot diverge.
 */
export const applyCreativeDirectionToMotion = (motion: MotionProject): MotionProject => {
    if (!motion.creativeDirection) return motion;
    const profile = resolveCreativeStyleProfile(motion.creativeDirection);
    const weights = FONT_WEIGHTS[profile.typographyTreatment];
    const transition = SCENE_TRANSITION[motion.creativeDirection.transitions.primary];

    return {
        ...motion,
        scenes: motion.scenes.map((scene, index) => ({
            ...scene,
            transitionIn: index === 0 ? { type: 'fade', durationSec: transition.durationSec } : transition,
            transitionOut: transition,
            layers: scene.layers.map((layer) => {
                const aligned = alignLayerToPalette(layer, profile.palette);
                if (layer.type !== 'text') return aligned;
                return {
                    ...aligned,
                    style: {
                        ...aligned.style,
                        fontWeight:
                            layer.role === 'headline' ? weights.headline : weights.body,
                    },
                };
            }),
        })),
    };
};

const isDynamicLayer = (layer: MotionLayer): boolean =>
    layer.entrance !== 'none' || layer.emphasis !== 'none' || layer.keyframes.length > 0;

/**
 * A static background plus moving copy is not a dynamic design. Both the
 * director and the worker refuse it so a failed generation cannot be recorded
 * as a successful animation.
 */
/** A split part of a scene, named `<scene>-p2`, `<scene>-p3`, ... by capSceneHold. */
const CONTINUATION_PART = /-p\d+$/;
export const assertExecutableMotionComposition = (motion: MotionProject): void => {

    const fail = (code: string, message: string): never => {
        throw Object.assign(new Error(message), { code, retryable: false });
    };
    if (motion.scenes.length === 0) fail('STATIC_MOTION_REJECTED', 'The composition has no scenes');

    for (const scene of motion.scenes) {
        const hasContent = scene.layers.some(
            (layer) => layer.type === 'text' && Boolean(layer.text?.trim())
        );
        // A continuation part is the same picture held longer: the copy belongs to
        // the first part and was already spoken, so it carries the photo and its
        // move without repeating the words.
        if (!hasContent && !CONTINUATION_PART.test(scene.sceneId)) {
            fail('STATIC_CONTENT_REJECTED', `Scene ${scene.sceneId} has no script-backed text`);
        }
        const dynamic =
            scene.layers.some(isDynamicLayer) ||
            (scene.transitionIn.type !== 'cut' && scene.transitionIn.durationSec > 0) ||
            (scene.transitionOut.type !== 'cut' && scene.transitionOut.durationSec > 0);
        if (!dynamic) {
            fail('STATIC_MOTION_REJECTED', `Scene ${scene.sceneId} has no motion directive`);
        }
    }
};
