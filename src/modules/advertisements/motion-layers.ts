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

/** Longest time one scene may hold a single photo before it is split. */
export const MAX_SCENE_HOLD_SEC = 12;

interface HoldScene {
    sceneId: string;
    durationSec: number;
    layers: MotionLayer[];
}

/**
 * Split a scene that would hold one photo for too long into equal parts. The
 * first part keeps all the copy; later parts keep the backdrop and photo only
 * (the Ken Burns move restarts, so the picture keeps moving), and the scene
 * transitions blend them. The scene count never goes past `maxScenes`.
 */
export const capSceneHold = <T extends HoldScene>(scenes: T[], maxScenes: number): T[] => {
    const result: T[] = [];
    const extra = scenes.reduce(
        (sum, scene) => sum + Math.max(0, Math.ceil(scene.durationSec / MAX_SCENE_HOLD_SEC) - 1),
        0
    );
    const allowSplit = scenes.length + extra <= maxScenes;
    for (const scene of scenes) {
        const parts = allowSplit ? Math.max(1, Math.ceil(scene.durationSec / MAX_SCENE_HOLD_SEC)) : 1;
        if (parts === 1) {
            result.push(scene);
            continue;
        }
        const each = Number((scene.durationSec / parts).toFixed(3));
        for (let part = 0; part < parts; part += 1) {
            const durationSec =
                part === parts - 1
                    ? Number((scene.durationSec - each * (parts - 1)).toFixed(3))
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
