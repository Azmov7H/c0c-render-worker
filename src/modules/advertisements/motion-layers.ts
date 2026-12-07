import type { MotionLayer } from './motion.schema';

/**
 * An AI scene can carry its own opaque full-bleed backdrop at the same depth as
 * the photo. The backdrop is drawn after the photo, so the photo is hidden and a
 * dark palette renders as a black video that render validation rejects. When the
 * scene has a photo, lift full-bleed backdrops above it as a translucent scrim.
 */
export const keepImageAboveBackdrop = (layers: MotionLayer[]): MotionLayer[] => {
    const image = layers.find((layer) => layer.type === 'image');
    if (!image) return layers;
    return layers.map((layer) => {
        if (layer.type !== 'background' || layer.z > image.z) return layer;
        const currentOpacity = typeof layer.style?.opacity === 'number' ? layer.style.opacity : 1;
        return {
            ...layer,
            z: image.z + 1,
            style: { ...layer.style, opacity: Math.min(currentOpacity, 0.25) },
        };
    });
};

/**
 * Longest time one scene may hold a single photo before it is split, when the caller
 * does not pass the duration-aware ceiling from `sceneHoldCeilingSec`.
 */
export const MAX_SCENE_HOLD_SEC = 12;

interface HoldScene {
    sceneId: string;
    durationSec: number;
    layers: MotionLayer[];
}

/**
 * Part counts per scene: start whole, then spend each free slot on whichever
 * scene currently holds longest, until nothing is over the ceiling or the
 * scene budget is spent.
 */
const planParts = <T extends HoldScene>(scenes: T[], maxScenes: number, ceiling: number): number[] => {
    const parts = scenes.map(() => 1);
    let total = scenes.length;
    while (total < maxScenes) {
        let worst = -1;
        let worstHold = ceiling;
        for (const [index, scene] of scenes.entries()) {
            const hold = scene.durationSec / parts[index];
            if (hold > worstHold) {
                worst = index;
                worstHold = hold;
            }
        }
        if (worst < 0) break;
        parts[worst] += 1;
        total += 1;
    }
    return parts;
};

/**
 * Split a scene that would hold one photo for too long into equal parts. The
 * first part keeps all the copy; later parts keep the backdrop and photo only
 * (the Ken Burns move restarts, so the picture keeps moving), and the scene
 * transitions blend them. The scene count never goes past `maxScenes`.
 *
 * When there are not enough slots to give every scene its ideal part count, the
 * slots are spent where they shorten the longest hold most, so a long video
 * still breaks its longest scenes instead of keeping them all whole.
 */
export const capSceneHold = <T extends HoldScene>(
    scenes: T[],
    maxScenes: number,
    holdCeilingSec: number = MAX_SCENE_HOLD_SEC
): T[] => {
    const ceiling = holdCeilingSec > 0 ? holdCeilingSec : MAX_SCENE_HOLD_SEC;
    const parts = planParts(scenes, maxScenes, ceiling);
    const result: T[] = [];
    for (const [index, scene] of scenes.entries()) {
        const count = parts[index];
        if (count === 1) {
            result.push(scene);
            continue;
        }
        const each = Number((scene.durationSec / count).toFixed(3));
        for (let part = 0; part < count; part += 1) {
            const durationSec =
                part === count - 1
                    ? Number((scene.durationSec - each * (count - 1)).toFixed(3))
                    : each;
            if (part === 0) {
                result.push({ ...scene, durationSec });
                continue;
            }
            result.push({
                ...scene,
                sceneId: `${scene.sceneId}-p${part + 1}`.slice(0, 64),
                durationSec,
                layers: scene.layers.filter((layer) => layer.type === 'background' || layer.type === 'image'),
            });
        }
    }
    return result;
};

const SCRIM_COLOR = '#0B0E14';
const SCRIM_MAX_OPACITY = 0.3;

const isFullBleed = (layer: MotionLayer): boolean =>
    layer.position.width >= 99 && layer.position.height >= 99 && layer.position.x <= 1 && layer.position.y <= 1;

const overlaps = (a: MotionLayer, b: MotionLayer): boolean =>
    a.position.x < b.position.x + b.position.width &&
    b.position.x < a.position.x + a.position.width &&
    a.position.y < b.position.y + b.position.height &&
    b.position.y < a.position.y + a.position.height;

const wordCount = (text: string | undefined): number => (text ?? '').trim().split(/\s+/).filter(Boolean).length;

/**
 * On-screen clean up applied to every scene at render time:
 * - section labels ("Hook", "Body 1") and "2/5" counters are editing notes, not copy;
 * - a full-bleed tint above the photo becomes a dark scrim so white text stays readable
 *   instead of washing the photo out with the palette colour;
 * - a one-word body chip (a pill that only repeats a single word) is dropped with its shape and icon.
 */
export const cleanSceneLayers = (layers: MotionLayer[]): MotionLayer[] => {
    const image = layers.find((layer) => layer.type === 'image');
    const singleWordChips = layers.filter(
        (layer) => layer.type === 'text' && layer.role === 'body' && wordCount(layer.text) <= 1
    );
    const kept = layers.filter((layer) => {
        if (layer.type === 'text') {
            if (layer.role === 'label') return false;
            if (/^\s*\d+\s*\/\s*\d+\s*$/.test(layer.text ?? '')) return false;
            if (singleWordChips.includes(layer)) return false;
            return true;
        }
        // A flat colour block laid over a photograph reads as a rendering fault, not a design:
        // the model asks for a 50% x 50% accent and the frame looks like a broken overlay. When the
        // scene has a photo the photo carries the frame, so the block is dropped and the plan's
        // line layers remain as the accent.
        if (layer.type === 'shape' && image && !isFullBleed(layer)) return false;
        if ((layer.type === 'shape' || layer.type === 'icon') && !isFullBleed(layer)) {
            return !singleWordChips.some((chip) => overlaps(layer, chip) || (layer.type === 'icon' && Math.abs(layer.position.y - chip.position.y) < chip.position.height));
        }
        return true;
    });
    if (!image) return kept;
    return kept.map((layer) => {
        if ((layer.type !== 'shape' && layer.type !== 'background') || !isFullBleed(layer) || layer.z <= image.z) return layer;
        const currentOpacity = typeof layer.style?.opacity === 'number' ? layer.style.opacity : 1;
        return {
            ...layer,
            style: { ...layer.style, background: SCRIM_COLOR, opacity: Math.min(currentOpacity, SCRIM_MAX_OPACITY) },
        };
    });
};
