/**
 * The direction palette used to be applied by replacing every shape, line and icon colour with the
 * single accent. The composer draws its orbit motif in accent tints (a 7% wash, a 30% chip, a solid
 * icon on top), so that flattened the drawing into one solid disc with nothing inside it, and it
 * turned the badge text cream on a yellow chip. These tests pin the tints and the contrast.
 */
import { describe, expect, it } from 'vitest';

import {
    alignLayerToPalette,
    retintToAccent,
} from '../src/modules/advertisements/creative-direction';
import type { MotionLayer } from '../src/modules/advertisements/motion.schema';

const palette = {
    background: '#12213A',
    accent: '#FBBF24',
    text: '#FFFBEB',
    muted: '#E7D7B0',
} as never;

const layer = (over: Partial<MotionLayer> & { id: string }): MotionLayer =>
    ({
        type: 'shape',
        z: 1,
        position: { x: 10, y: 10, width: 10, height: 10 },
        style: {},
        entrance: 'fade',
        exit: 'fade',
        emphasis: 'none',
        keyframes: [],
        ...over,
    }) as unknown as MotionLayer;

const lightnessOf = (hex: string): number => {
    const value = hex.replace('#', '');
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16) / 255);
    return (Math.max(r, g, b) + Math.min(r, g, b)) / 2;
};

describe('direction palette keeps the drawing intact', () => {
    it('re-tints a colour without changing how light it is', () => {
        for (const authored of ['#E4EDFA', '#B1CBF0', '#1766D3', '#C3D7F4']) {
            const tinted = retintToAccent(authored, palette.accent);
            expect(Math.abs(lightnessOf(tinted) - lightnessOf(authored))).toBeLessThan(0.02);
        }
    });

    it('leaves an unparseable colour alone rather than guessing', () => {
        expect(retintToAccent('rgb(1, 2, 3)', palette.accent)).toBe('rgb(1, 2, 3)');
    });

    it('keeps the orbit, its satellite and its icon apart instead of collapsing them', () => {
        const orbit = alignLayerToPalette(layer({ id: 'orbit', style: { background: '#E4EDFA' } }), palette);
        const satellite = alignLayerToPalette(layer({ id: 'sat0-ring', style: { background: '#B1CBF0' } }), palette);
        const core = alignLayerToPalette(layer({ id: 'core-ring', style: { background: '#1766D3' } }), palette);
        const icon = alignLayerToPalette(
            layer({ id: 'sat0-icon', type: 'icon', icon: 'clock', style: { color: '#1766D3' } }),
            palette
        );

        const orbitColor = String(orbit.style?.background);
        const satelliteColor = String(satellite.style?.background);
        const coreColor = String(core.style?.background);

        expect(new Set([orbitColor, satelliteColor, coreColor]).size).toBe(3);
        expect(lightnessOf(orbitColor)).toBeGreaterThan(lightnessOf(satelliteColor));
        expect(lightnessOf(satelliteColor)).toBeGreaterThan(lightnessOf(coreColor));
        // The icon has to stay visible against the chip it sits on.
        expect(lightnessOf(String(icon.style?.color))).toBeLessThan(lightnessOf(satelliteColor));
    });

    it('keeps badge text dark on the light chip it sits on', () => {        const chip = alignLayerToPalette(layer({ id: 'pill', style: { background: '#C3D7F4' } }), palette);
        const badge = alignLayerToPalette(
            layer({ id: 'pill-text', type: 'text', role: 'badge', style: { color: '#0F172A' } } as never),
            palette
        );

        expect(lightnessOf(String(chip.style?.background))).toBeGreaterThan(0.7);
        expect(lightnessOf(String(badge.style?.color))).toBeLessThan(0.3);
    });

    it('leaves a badge that sits on the photo itself on the palette colour', () => {
        // The scene index is a badge with no chip behind it, so it follows the photo rules.
        const index = alignLayerToPalette(
            layer({ id: 'index', type: 'text', role: 'badge', style: { color: '#666C7A' } } as never),
            palette
        );
        expect(index.style?.color).toBe(palette.muted);
    });

    it('still paints a colourless icon with the accent and a headline with the palette text', () => {
        const icon = alignLayerToPalette(
            layer({ id: 'icon', type: 'icon', icon: 'check', style: { opacity: 0.9 } }),
            palette
        );
        const headline = alignLayerToPalette(
            layer({ id: 'h0', type: 'text', role: 'headline', style: { color: '#0F172A' } } as never),
            palette
        );

        expect(icon.style?.color).toBe(palette.accent);
        expect(icon.style?.opacity).toBe(0.9);
        expect(headline.style?.color).toBe(palette.text);
    });

    it('moves a background layer onto the palette background', () => {
        const background = alignLayerToPalette(
            layer({ id: 'bg', type: 'background', style: { background: '#F3F7FD' } }),
            palette
        );
        expect(background.style?.background).toBe(palette.background);
    });
});
