import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
    cueEventsForProject,
    cueEventsForScene,
    MARK_DELAY,
    renderCueTrack,
    TYPING_SECONDS,
    writeCueTrack,
} from '../src/modules/advertisements/scenes-cues';

const words = (times: number[]): Array<[string, number, number]> => times.map((t, i) => [`w${i}`, t, t + 0.3]);
const scene = (components: Array<{ kind: string; props: Record<string, any> }>, times = [0, 1, 2, 3, 4, 5]) => ({
    start: 0, end: 6, words: words(times), components,
});

describe('scene cues land on what the viewer can see', () => {
    it('types a key cue across the typing window and stops at its end', () => {
        const cues = cueEventsForScene(scene([{ kind: 'terminal', props: { at: 0, command: 'npx avyra build', output: ['a'] } }]));
        const keys = cues.filter((c) => c.kind === 'key');
        expect(keys.length).toBeGreaterThan(10);
        expect(keys[0].at).toBeCloseTo(0, 5);
        expect(keys[keys.length - 1].at).toBeLessThan(TYPING_SECONDS);
        expect(keys[keys.length - 1].at).toBeGreaterThan(TYPING_SECONDS - 0.06);
    });

    it('feeds one cue per printed line, and no line before the typing ends', () => {
        const cues = cueEventsForScene(
            scene([{ kind: 'terminal', props: { at: 0, command: 'x', output: ['one', 'two', 'three', 'four'] } }])
        );
        const feeds = cues.filter((c) => c.kind === 'feed').map((c) => c.at);
        expect(feeds).toHaveLength(4);
        expect(feeds[0]).toBeGreaterThanOrEqual(0.85);
        for (let i = 1; i < feeds.length; i += 1) expect(feeds[i]).toBeGreaterThan(feeds[i - 1]);
    });

    it('puts the error thunk on the marked line, not on the word that names it', () => {
        const cues = cueEventsForScene(
            scene([{ kind: 'codeerror', props: { at: 3, typeFrom: 0, typeTo: 2, lines: [], error: 'x', failLine: 2 } }])
        );
        const thunk = cues.find((c) => c.kind === 'thunk');
        expect(thunk).toBeDefined();
        expect(thunk!.at).toBeCloseTo(3 + MARK_DELAY, 5);
    });

    it('feeds a receipt once per printed line and once for the total', () => {
        const cues = cueEventsForScene(
            scene([{ kind: 'receipt', props: { at: 0, shop: 's', items: [{ label: 'a', value: '1' }, { label: 'b', value: '2' }], total: { label: 't', value: '3' } } }])
        );
        expect(cues.filter((c) => c.kind === 'feed')).toHaveLength(3);
    });

    it('gives a stamp a thunk on the beat its impact settles', () => {
        const cues = cueEventsForScene(scene([{ kind: 'newspaper', props: { at: 0, stamp: 'x', stampAt: 4 } }]));
        const thunk = cues.find((c) => c.kind === 'thunk');
        expect(thunk!.at).toBeCloseTo(4 + MARK_DELAY, 5);
    });
});

describe('the cue track it renders', () => {
    const rms = (buf: Buffer, from: number, to: number, sampleRate = 44100) => {
        const start = Math.round(from * sampleRate) * 2;
        const end = Math.min(Math.round(to * sampleRate) * 2, buf.length);
        let sum = 0; let n = 0;
        for (let i = start; i < end; i += 2) { const v = buf.readInt16LE(i) / 32768; sum += v * v; n += 1; }
        return n ? Math.sqrt(sum / n) : 0;
    };

    it('sounds where a cue is due and is silent where none is', () => {
        const events = [
            { at: 0.2, kind: 'key' as const, gain: 0.5 },
            { at: 0.24, kind: 'key' as const, gain: 0.5 },
            { at: 0.9, kind: 'feed' as const, gain: 0.7 },
            { at: 2.0, kind: 'thunk' as const, gain: 1 },
        ];
        const wav = renderCueTrack(events, 3);
        expect(wav.slice(0, 4).toString()).toBe('RIFF');
        expect(rms(wav, 0.2, 0.26)).toBeGreaterThan(0.002);
        expect(rms(wav, 1.2, 1.8)).toBe(0);
        expect(rms(wav, 2.0, 2.3)).toBeGreaterThan(0.02);
        expect(rms(wav, 2.6, 3.0)).toBe(0);
    });

    it('renders the same bytes twice, so a cue pack is reproducible', () => {
        const events = [{ at: 0.5, kind: 'feed' as const, gain: 0.6 }];
        expect(renderCueTrack(events, 1).equals(renderCueTrack(events, 1))).toBe(true);
    });
});

describe('the cue track a whole project asks for', () => {
    it('shifts each scene onto the project clock and writes one file', async () => {
        const project = {
            scenes: [
                { start: 0, end: 6, words: words([0, 1, 2]), components: [{ kind: 'terminal', props: { at: 0, command: 'x', output: ['a'] } }] },
                { start: 6, end: 12, words: words([6, 7, 8]), components: [{ kind: 'codeerror', props: { at: 1, typeFrom: 0, typeTo: 1, lines: [], error: 'e', failLine: 0 } }] },
            ],
        };
        const cues = cueEventsForProject(project);
        const thunk = cues.filter((c) => c.kind === 'thunk');
        expect(thunk).toHaveLength(1);
        expect(thunk[0].at).toBeCloseTo(6 + 1 + MARK_DELAY, 5);
        const dir = mkdtempSync(join(tmpdir(), 'cues-'));
        const path = await writeCueTrack(project, dir);
        expect(path).toBe(join(dir, 'scenes-cues.wav'));
        expect(readFileSync(path!).slice(0, 4).toString()).toBe('RIFF');
    });

    it('adds no audio input at all when a project asks for no cues', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'cues-'));
        const path = await writeCueTrack({ scenes: [{ start: 0, end: 3, words: words([0, 1]), components: [{ kind: 'kinetic', props: { at: 0 } }] }] }, dir);
        expect(path).toBeNull();
    });
});
