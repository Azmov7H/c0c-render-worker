/**
 * Captions for one chunk of a chunked render.
 *
 * A chunk job passed no captions at all, so the engine fell back to lifting each scene's own
 * sentence: captions showed only where the director had written a sentence into a scene, which left
 * whole minutes of narration uncaptioned and repeated the opening line wherever the director reused
 * it. The whole-video caption track already exists — it is built from the narration segments — so a
 * chunk takes the slice of it that falls inside its own window, shifted to chunk-local time.
 *
 * Both helpers are arithmetic on stored data, so they are testable without a browser or a worker.
 */
import type { MotionProject } from './motion.schema';
import type { CaptionChunk } from './motion-engine';

/** Where a chunk starts in the whole video: the scenes that precede its first scene. */
export const chunkStartSec = (
    wholeScenes: ReadonlyArray<{ sceneId?: string; durationSec: number }>,
    sliceScenes: ReadonlyArray<{ sceneId?: string }>
): number => {
    const first = sliceScenes[0]?.sceneId;
    if (!first) return 0;
    let offset = 0;
    for (const scene of wholeScenes) {
        if (scene.sceneId === first) return offset;
        offset += Number(scene.durationSec) || 0;
    }
    // A slice whose first scene is not in the whole composition is not a slice of it. Starting at
    // zero keeps the first chunk's captions right and never shifts them by a guess.
    return 0;
};

/**
 * The caption chunks inside `[fromSec, toSec)`, shifted so the window's start is 0.
 *
 * A line that straddles the window edge is kept on both sides, clipped to the edge, so a chunk never
 * drops the words that are being spoken as it begins.
 */
export const windowCaptions = (
    chunks: ReadonlyArray<CaptionChunk>,
    fromSec: number,
    toSec: number
): CaptionChunk[] => {
    const from = Math.max(0, fromSec);
    const to = Math.max(from, toSec);
    const out: CaptionChunk[] = [];
    for (const chunk of chunks) {
        if (chunk.endSec <= from || chunk.startSec >= to) continue;
        const startSec = Math.max(chunk.startSec, from) - from;
        const endSec = Math.min(chunk.endSec, to) - from;
        if (!(endSec > startSec)) continue;
        out.push({
            startSec: Number(startSec.toFixed(3)),
            endSec: Number(endSec.toFixed(3)),
            text: chunk.text,
        });
    }
    return out;
};

/**
 * What the engine is told about captions for one render.
 *
 * `false` is the ad switching captions off, and it means the band draws nothing. An empty list is
 * not the same thing: the engine reads it as a caller that never asked, and falls back to the
 * sentences it lifted off the frame - so a switched-off caption came back as narration on the
 * picture, which is the defect this pins.
 */
export const captionsForRender = <T>(captionsEnabled: boolean, chunks: T[]): T[] | false =>
    captionsEnabled ? chunks : false;

/**
 * Drop the words that are about to be drawn as a caption from the frame itself.
 *
 * A composition can carry a scene's spoken sentence as on-image text. With the caption band on,
 * those same words are then written twice: once over the photograph and once in the band. The band
 * is the one that follows the voice, so the frame keeps only its short type (titles, chips, badges,
 * the kinetic headline tokens) and the sentence leaves with the caption track.
 *
 * Only called when captions will actually be drawn: with captions switched off the sentence is the
 * only place the words appear, and it stays on the frame.
 */
/** A spoken line drawn on the picture must match the caption's words, not its punctuation. */
export const normaliseForCaptionMatch = (value: unknown): string =>
    String(value ?? '')
        .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();

/**
 * Shorter than this is a glyph, not a word: a counter, a slash, a single letter.
 *
 * The floor is deliberately tiny. The test that keeps a chip is "the narration does not say these
 * words", not length: the reference's chip is a word the narration never speaks, while a spoken
 * line split across two layers leaves a fragment like «التي تشربها» that a length floor would keep
 * on the photograph with the caption saying it underneath.
 */
export const SPOKEN_OVERLAY_MIN_CHARS = 4;

/**
 * Remove the lines that repeat what the caption says.
 *
 * Length alone was the old rule, so any spoken line under sixty characters stayed on the picture and
 * was then written again in the band: Ali asked for no text over the image and has complained twice
 * about reading the same sentence twice. A layer now leaves the frame when its words are in the
 * narration being captioned, whatever its length, and stays when it is a term or a chip.
 */
/**
 * The layers that are the picture, and the ones the reference keeps on top of it.
 *
 * With a caption band under the frame, the photograph is the picture and the band carries the words.
 * Everything the director draws over the photograph - badges, section labels, the headline, the body
 * paragraph, the scrim and pill shapes behind the badges, rules and icons - is a second copy of what
 * the band already says, or furniture that only existed to hold it. Ali asked for no text over the
 * image in December and for a single term label plus the channel watermark, which the engine draws
 * itself and which is not a layer here.
 */
export const CINEMATIC_KEEP_TYPES = ['background', 'image'] as const;
export const CINEMATIC_KEEP_TEXT_ROLES = ['chip', 'term'] as const;

/**
 * The composition with only its picture left on the frame.
 *
 * Used when a caption band is drawn. An overlay ad keeps its designed frame: the rule is about the
 * band, not about the style, so nothing changes for an ad that draws its caption over the picture.
 */
export const toCinematicFrame = (motion: MotionProject): { motion: MotionProject; removed: number } => {
    let removed = 0;
    const scenes = motion.scenes.map((scene) => {
        const kept = scene.layers.filter((layer) => {
            const type = String((layer as { type?: unknown }).type ?? '');
            if ((CINEMATIC_KEEP_TYPES as readonly string[]).includes(type)) return true;
            const role = String((layer as { role?: unknown }).role ?? '');
            const isChip = type === 'text' && (CINEMATIC_KEEP_TEXT_ROLES as readonly string[]).includes(role);
            if (isChip) return true;
            removed += 1;
            return false;
        });
        return kept.length === scene.layers.length ? scene : { ...scene, layers: kept };
    });
    return { motion: removed > 0 ? { ...motion, scenes } : motion, removed };
};

export const stripSpokenSentences = (
    motion: MotionProject,
    isSentence: (value: unknown) => boolean,
    captionTexts: string[] = []
): { motion: MotionProject; removed: number } => {
    const spoken = captionTexts.map(normaliseForCaptionMatch).filter((text) => text.length > 0);
    const repeatsTheCaption = (value: unknown): boolean => {
        if (isSentence(value)) return true;
        const text = normaliseForCaptionMatch(value);
        if (text.length < SPOKEN_OVERLAY_MIN_CHARS) return false;
        return spoken.some((line) => line.includes(text) || text.includes(line));
    };
    let removed = 0;
    const scenes = motion.scenes.map((scene) => {
        const kept = scene.layers.filter((layer) => {
            if (layer.type !== 'text' || !repeatsTheCaption(layer.text)) return true;
            removed += 1;
            return false;
        });
        return kept.length === scene.layers.length ? scene : { ...scene, layers: kept };
    });
    return { motion: removed > 0 ? { ...motion, scenes } : motion, removed };
};
