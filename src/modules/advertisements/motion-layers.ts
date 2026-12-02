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
            style: { ...layer.style, opacity: Math.min(currentOpacity, 0.4) },
        };
    });
};
