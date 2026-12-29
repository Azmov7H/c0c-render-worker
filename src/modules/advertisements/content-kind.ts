/**
 * What kind of video this is, decided once and carried.
 *
 * On 29 Dec the zodiac film came back as a data-viz deck for a crime-story teaser, and the owner's
 * words were the spec: "ده المفروض فديو تشويقي و المحتوي يكون سردي مش رسوم بيانية" - this was meant to
 * be a teaser and the content should be narrative, not charts. The fault was not the drawings; it was
 * that nothing in the pipeline ever decided what kind of film this was, so every sentence was planned
 * the same way and the medium fell out of whichever component the planner reached for.
 *
 * The kind is decided here, from the idea and the channel, stored on the advertisement, and read by
 * everything downstream: the script shape, the reading prompt, the drawing composer, the music bed and
 * the pacing. It is a default the person can change - the platform decides intelligently, the owner
 * decides finally - so this function only ever proposes a starting value.
 */

export const CONTENT_KINDS = ['narrative', 'explainer', 'promo'] as const;
export type ContentKind = (typeof CONTENT_KINDS)[number];

export const DEFAULT_CONTENT_KIND: ContentKind = 'narrative';

const isContentKind = (value: unknown): value is ContentKind =>
    typeof value === 'string' && (CONTENT_KINDS as readonly string[]).includes(value);

/** Words that say a script is teaching rather than telling: a how-to, a comparison, a breakdown. */
const EXPLAINER_CUES = [
    'كيف',
    'شرح',
    'اشرح',
    'دليل',
    'خطوات',
    'طريقة',
    'ازاي',
    'إزاي',
    'ليه',
    'لماذا',
    'الفرق بين',
    'مقارنة',
    'يعني ايه',
    'يعني إيه',
    'how to',
    'explained',
    'guide',
    'versus',
    'vs ',
];

/** Words that say a script is telling a story: a case, a history, a record, a person's account. */
const NARRATIVE_CUES = [
    'قصة',
    'القضية',
    'حكاية',
    'سجل',
    'تاريخ',
    'سيرة',
    'جريمة',
    'قاتل',
    'لغز',
    'اختفى',
    'story',
    'the case',
    'history of',
    'the mystery',
];

/** Channels whose audience expects a story first: a teaser channel, a shorts feed. */
const NARRATIVE_PLATFORMS = ['tiktok', 'instagram', 'youtube'];

export interface ContentKindInput {
    /**
     * The style the person already picked on the create screen. It is the strongest signal there is -
     * `story` is a narrative, `explainer` an explainer, `promo` a promo - and the other styles leave
     * the kind to the idea and the channel.
     */
    style?: string | null;
    /** What the person typed as the idea or the project name. */
    idea?: string | null;
    platform?: string | null;
    /** The look chosen on the create screen, when there is one. */
    visualStyle?: string | null;
    /** A kind the person picked. It wins over everything derived here. */
    requested?: unknown;
}

/**
 * The kind this film is, as a default the person can change.
 *
 * A requested kind is returned untouched. Otherwise the idea's own words decide first - an explicit
 * how-to is an explainer whatever channel it is on, and an explicit story is a narrative - and only
 * when the idea says nothing does the channel decide, because a teaser feed expects a story and a
 * tutorial channel does not.
 */
export const contentKindFor = (input: ContentKindInput): ContentKind => {
    if (isContentKind(input.requested)) return input.requested;
    const style = String(input.style ?? '').toLowerCase();
    if (style === 'story') return 'narrative';
    if (style === 'explainer') return 'explainer';
    if (style === 'promo') return 'promo';
    const text = String(input.idea ?? '').toLowerCase();
    const explains = EXPLAINER_CUES.some((cue) => text.includes(cue));
    const tells = NARRATIVE_CUES.some((cue) => text.includes(cue));
    if (explains && !tells) return 'explainer';
    if (tells) return 'narrative';
    const platform = String(input.platform ?? '').toLowerCase();
    if (NARRATIVE_PLATFORMS.includes(platform)) return 'narrative';
    return DEFAULT_CONTENT_KIND;
};

/**
 * The medium rule the reading and the planner are given for a kind.
 *
 * The reading returns a relation per sentence; this is the sentence that tells it what the film is
 * allowed to draw. It is passed as one line rather than left to the planner's taste, because taste is
 * what produced twenty-five drawings in a twenty-nine-scene teaser.
 */
export const mediumRuleFor = (kind: ContentKind): string => {
    if (kind === 'explainer') {
        return 'الصور والرسوم هي الأساس: ارسم الرسم البياني أو المخطط أو المقارنة لما الجملة تشرح رقم أو خطوات أو فرق، والصورة الفوتوغرافية للشيء نفسه لما الجملة تعرّفه.';
    }
    // narrative and promo share one rule: the picture carries the film, and a panel has to earn its place.
    return 'كل مشهد صورة للشيء نفسه - الشخص أو المكان أو الزمن أو الدليل. ما ترسمش لوحة إلا لو الجملة نفسها رقم أو تاريخ أو سلسلة خطوات أو مقارنة أو آلية، والرسم لازم يكون العلاقة اللي الجملة بتقولها بالظبط.';
};

/** Whether a drawn panel is allowed at all for this kind when its sentence carries no relation. */
export const drawingNeedsRelation = (kind: ContentKind): boolean => kind !== 'explainer';
