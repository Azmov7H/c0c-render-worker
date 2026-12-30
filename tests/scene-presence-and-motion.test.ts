import { describe, expect, it } from 'vitest';

import {
    bandMotion,
    bandPresenceShare,
    groundLumaOf,
    longestFailingRun,
    SCENE_MOTION_LUMA_FLOOR,
    SCENE_PRESENCE_FLOOR,
    SCENE_STILL_PRESENCE_MIN,
    SCENE_BLANK_MIN_RUN_SEC,
    SCENE_STILL_MIN_RUN_SEC,
    type BandFrameReading,
} from '../src/modules/advertisements/render-validation';

/**
 * The two questions the blank-scene guard asks, tested apart.
 *
 * On 30 Dec a film was refused at 114.99s for "drawing nothing" on a frame that held a real
 * photograph: brown kraft paper filling the band, its caption and its Unsplash credit on it. The
 * guard measured the band's deviation from its own median, which asks how busy a frame is, so a plain
 * sheet of paper scored 0.4% and read as empty. The frame is real and the measurement was wrong.
 *
 * What replaces it is presence (is this the theme's ground, or is something on it) and motion (does
 * the frame change from one frame to the next). Both are tested here against the two failure shapes
 * that matter: an empty scene, and a photograph that never moves.
 */

const band = (value: number, size = 64): Uint8Array => new Uint8Array(size).fill(value);

const readings = (
    frames: ReadonlyArray<{ presence: number; motion: number }>,
    fps = 2
): BandFrameReading[] =>
    frames.map((frame, index) => ({
        timeSec: index / fps,
        presence: frame.presence,
        motion: frame.motion,
        ink: 0,
    }));

describe('the ground the presence test is measured against', () => {
    it('reads the zodiac theme ground as its luma, not as a constant', () => {
        // #12213A: 18, 33, 58 - the composition's own background fill.
        expect(groundLumaOf('#12213A')).toBeCloseTo(31.6, 1);
        expect(groundLumaOf('12213A')).toBeCloseTo(31.6, 1);
        expect(groundLumaOf('#FFFFFF')).toBeCloseTo(255, 1);
        expect(groundLumaOf(undefined)).toBeUndefined();
        expect(groundLumaOf('navy')).toBeUndefined();
    });
});

describe('presence: is there a picture on this scene at all', () => {
    it('scores the bare ground as nothing present', () => {
        expect(bandPresenceShare(band(32), 32)).toBe(0);
        // Codec noise around the ground is still the ground.
        expect(bandPresenceShare(band(38), 32)).toBe(0);
    });

    it('scores a plain photograph as present, which the ink measure could not', () => {
        // The refused frame: a sheet of kraft paper, luma 144, against a ground of 32.
        expect(bandPresenceShare(band(144), 32)).toBe(1);
    });

    it('scores a small drawn figure on the ground as present', () => {
        const frame = band(32, 100);
        frame.fill(200, 0, 8); // an 8% figure
        expect(bandPresenceShare(frame, 32)).toBeCloseTo(0.08, 2);
        expect(bandPresenceShare(frame, 32)).toBeGreaterThan(SCENE_PRESENCE_FLOOR);
    });

    it('names a run of ground as a scene holding no picture', () => {
        const frames = readings([
            { presence: 1, motion: 2 },
            { presence: 0, motion: 0 },
            { presence: 0, motion: 0 },
            { presence: 0, motion: 0 },
            { presence: 0, motion: 0 },
            { presence: 1, motion: 2 },
        ]);
        const run = longestFailingRun(
            frames,
            0,
            3,
            (frame) => frame.presence < SCENE_PRESENCE_FLOOR,
            (frame) => frame.presence,
            SCENE_BLANK_MIN_RUN_SEC
        );
        expect(run).not.toBeNull();
        expect(run?.seconds).toBeGreaterThanOrEqual(SCENE_BLANK_MIN_RUN_SEC);
        expect(run?.worst).toBe(0);
    });

    it('does not call a scene empty for a short dip, which is a transition', () => {
        const frames = readings([
            { presence: 1, motion: 2 },
            { presence: 0, motion: 0 },
            { presence: 1, motion: 2 },
            { presence: 1, motion: 2 },
        ]);
        const run = longestFailingRun(
            frames,
            0,
            2,
            (frame) => frame.presence < SCENE_PRESENCE_FLOOR,
            (frame) => frame.presence,
            SCENE_BLANK_MIN_RUN_SEC
        );
        expect(run).toBeNull();
    });
});

describe('motion: does the frame live', () => {
    it('reads the change between consecutive frames, not their deviation from a median', () => {
        const first = band(32);
        first.fill(200, 0, 32);
        const second = band(32);
        second.fill(200, 32, 64);
        // Both frames are half ink by the old measure, and they are different frames.
        expect(bandMotion(first, second)).toBeGreaterThan(0);
        expect(bandMotion(first, first)).toBe(0);
    });

    it('refuses a photograph that never moves, even though a picture fills the frame', () => {
        // The case the parent named: nine seconds of paper, frozen. Presence is total; motion is nil.
        const frozen = readings(
            Array.from({ length: 20 }, () => ({ presence: 1, motion: 0 }))
        );
        const run = longestFailingRun(
            frozen,
            0,
            9,
            (frame) => frame.motion <= SCENE_MOTION_LUMA_FLOOR && frame.presence >= SCENE_STILL_PRESENCE_MIN,
            (frame) => frame.motion,
            SCENE_STILL_MIN_RUN_SEC
        );
        expect(run).not.toBeNull();
        expect(run?.seconds).toBeGreaterThanOrEqual(SCENE_STILL_MIN_RUN_SEC);
    });

    it('passes a still photograph under a slow push', () => {
        // A camera move changes a frame every frame at the creases and edges; it is alive.
        const pushed = readings(
            Array.from({ length: 20 }, (_, index) => ({ presence: 1, motion: 1.4 + (index % 3) * 0.2 }))
        );
        const run = longestFailingRun(
            pushed,
            0,
            9,
            (frame) => frame.motion <= SCENE_MOTION_LUMA_FLOOR && frame.presence >= SCENE_STILL_PRESENCE_MIN,
            (frame) => frame.motion,
            SCENE_STILL_MIN_RUN_SEC
        );
        expect(run).toBeNull();
    });

    it('does not ask a small drawn figure to move every frame', () => {
        // A figure animates in steps and covers a fraction of the band: not this question.
        const figure = readings(Array.from({ length: 20 }, () => ({ presence: 0.08, motion: 0 })));
        const run = longestFailingRun(
            figure,
            0,
            9,
            (frame) => frame.motion <= SCENE_MOTION_LUMA_FLOOR && frame.presence >= SCENE_STILL_PRESENCE_MIN,
            (frame) => frame.motion,
            SCENE_STILL_MIN_RUN_SEC
        );
        expect(run).toBeNull();
    });
});
