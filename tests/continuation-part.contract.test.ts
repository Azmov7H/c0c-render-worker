import { describe, expect, it } from 'vitest';
import { assertExecutableMotionComposition } from '../src/modules/advertisements/creative-direction';
import type { MotionProject } from '../src/modules/advertisements/motion.schema';

const layer = (type: string, text?: string) =>
    ({ id: type, type, z: 0, text, role: text ? 'body' : undefined, entrance: 'fade', emphasis: 'none', keyframes: [] }) as never;
const scene = (sceneId: string, layers: unknown[]) =>
    ({ sceneId, layers, transitionIn: { type: 'fade', durationSec: 0.4 }, transitionOut: { type: 'fade', durationSec: 0.4 } }) as never;

describe('assertExecutableMotionComposition continuation parts', () => {
    it('accepts a held continuation part without text', () => {
        const motion = { scenes: [scene('scene-1', [layer('text', 'hello')]), scene('scene-1-p2', [layer('image')])] } as unknown as MotionProject;
        expect(() => assertExecutableMotionComposition(motion)).not.toThrow();
    });
    it('still rejects a first scene without text', () => {
        const motion = { scenes: [scene('scene-2', [layer('image')])] } as unknown as MotionProject;
        expect(() => assertExecutableMotionComposition(motion)).toThrow(/no script-backed text/);
    });
});
