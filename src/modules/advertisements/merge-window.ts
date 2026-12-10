/**
 * What a merge job knows about the video it is joining, taken from the chunks themselves.
 *
 * A merge job is queued with the last chunk's config, so nothing on the merge job describes the
 * whole video. The chunks do: each scenes chunk carries its own window, clock shifted to zero. Pure,
 * so the three shapes a merge meets (contiguous windows, chunks with no windows, chunks that each
 * carry the whole plan) are tested without ffmpeg.
 */
interface WindowScene {
    id?: unknown;
    end?: unknown;
}
interface WindowProject {
    scenes?: WindowScene[];
    sceneTotal?: number;
}
export interface MergeChunk {
    index: number;
    scenesOverride?: unknown;
}
export interface ScenesMergePlan {
    /** The whole video's length: the sum of the chunk windows. The scenes engine draws no intro. */
    totalSec: number;
    /** Where one scene ends and the next begins, on the joined video's clock. */
    boundariesSec: number[];
}

const round3 = (value: number): number => Number(value.toFixed(3));

/** Two chunks with the same index mean two renders of one slice: the join would repeat a window. */
export const assertDistinctChunkIndexes = (indexes: number[]): void => {
    const seen = new Set<number>();
    for (const index of indexes) {
        if (seen.has(index)) {
            throw Object.assign(new Error(`Chunk ${index} has more than one completed render in this group`), {
                code: 'CHUNK_DUPLICATE',
                retryable: false,
            });
        }
        seen.add(index);
    }
};

/**
 * The plan for joining scenes chunks, or null when the chunks do not each carry a window of their
 * own, in which case the caller keeps the document's own length. Null is never a zero: an empty or
 * ambiguous answer must fall back, not pass a join of the wrong length.
 */
export const scenesMergePlan = (chunks: MergeChunk[]): ScenesMergePlan | null => {
    if (!chunks.length) return null;
    const projects = chunks.map((chunk) => chunk.scenesOverride as WindowProject | undefined);
    if (projects.some((project) => !project || !Array.isArray(project.scenes) || project.scenes.length === 0)) {
        return null;
    }
    const ordered = chunks
        .map((chunk, position) => ({ index: chunk.index, project: projects[position] as Required<Pick<WindowProject, 'scenes'>> & WindowProject }))
        .sort((a, b) => a.index - b.index);

    // A chunk that carries the whole plan repeats scenes another chunk also carries. Summing those
    // windows would count the plan once per chunk.
    const ids = new Set<string>();
    let sceneCount = 0;
    for (const { project } of ordered) {
        for (const scene of project.scenes) {
            sceneCount += 1;
            if (typeof scene.id === 'string') {
                if (ids.has(scene.id)) return null;
                ids.add(scene.id);
            }
        }
    }
    const declaredTotal = ordered[0].project.sceneTotal;
    if (typeof declaredTotal === 'number' && declaredTotal !== sceneCount) return null;

    let offset = 0;
    const boundaries: number[] = [];
    for (const { project } of ordered) {
        const ends = project.scenes.map((scene) => Number(scene.end));
        if (ends.some((end) => !Number.isFinite(end) || end <= 0)) return null;
        for (const end of ends) boundaries.push(round3(offset + end));
        offset += Math.max(...ends);
    }
    const totalSec = round3(offset);
    if (!(totalSec > 0)) return null;
    return { totalSec, boundariesSec: boundaries.filter((at) => at < totalSec) };
};

type DrawnOutput = { drawnWith?: 'motion' | 'scenes'; drawFallbackReason?: string } | undefined;

/**
 * What the joined video was drawn with, from what its chunks report. Any chunk that fell back to
 * the motion composition makes the video a motion video and keeps the first reason given. When the
 * chunks report nothing, a merge of scenes windows is a scenes video and anything else is motion.
 */
export const mergedDrawnWith = (
    outputs: DrawnOutput[],
    hasScenesWindows: boolean
): { drawnWith?: 'motion' | 'scenes'; drawFallbackReason?: string } => {
    const fallen = outputs.find((output) => output?.drawnWith === 'motion' && output.drawFallbackReason);
    if (fallen) return { drawnWith: 'motion', drawFallbackReason: fallen.drawFallbackReason };
    if (outputs.some((output) => output?.drawnWith === 'motion')) return { drawnWith: 'motion' };
    if (outputs.length > 0 && outputs.every((output) => output?.drawnWith === 'scenes')) return { drawnWith: 'scenes' };
    // Chunks that report nothing and carry no windows drew the motion composition: a chunk with no
    // window always does. Returning nothing would leave the previous render's claim on the ad.
    return { drawnWith: hasScenesWindows ? 'scenes' : 'motion' };
};
