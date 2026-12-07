import { describe, expect, it } from 'vitest';

import { buildAudioMixArgs } from '../src/modules/advertisements/scenes-audio-mix';

describe('the render audio mix', () => {
    it('sums the layers without dividing them by the number of inputs', () => {
        const mix = buildAudioMixArgs(
            [
                { path: '/tmp/narration.wav', volume: 1, delayMs: 0 },
                { path: '/tmp/scenes-cues.wav', volume: 0.35, delayMs: 0 },
            ],
            12,
            0
        );
        // amix normalises by default, which quietens the narration by 6dB for every track added.
        // A cue track must not cost the speech any level, so the mix must say normalize=0.
        expect(mix.filter).toContain('amix=inputs=2');
        expect(mix.filter).toContain('normalize=0');
        expect(mix.filter).toContain('alimiter=limit=0.95');
        expect(mix.inputs).toHaveLength(4);
        expect(mix.inputs).toEqual(['-i', '/tmp/narration.wav', '-i', '/tmp/scenes-cues.wav']);
        expect(mix.outputs).toContain('[aout]');
    });

    it('carries the cue volume and the intro shift into the graph', () => {
        const mix = buildAudioMixArgs([{ path: '/tmp/scenes-cues.wav', volume: 0.35, delayMs: 250 }], 6, 2.4);
        expect(mix.filter).toContain('volume=0.350');
        expect(mix.filter).toContain('adelay=2650|2650');
        expect(mix.filter).toContain('atrim=0:6.000');
    });

    it('renders silent rather than inventing an empty track', () => {
        const mix = buildAudioMixArgs([], 6);
        expect(mix.inputs).toEqual([]);
        expect(mix.outputs).toEqual(['-an']);
        expect(mix.filter).toBeUndefined();
    });
});
