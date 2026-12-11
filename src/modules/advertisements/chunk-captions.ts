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
export const stripSpokenSentences = (
    motion: MotionProject,
    isSentence: (value: unknown) => boolean
): { motion: MotionProject; removed: number } => {
    let removed = 0;
    const scenes = motion.scenes.map((scene) => {
        const kept = scene.layers.filter((layer) => {
            if (layer.type !== 'text' || !isSentence(layer.text)) return true;
            removed += 1;
            return false;
        });
        return kept.length === scene.layers.length ? scene : { ...scene, layers: kept };
    });
    return { motion: removed > 0 ? { ...motion, scenes } : motion, removed };
};
