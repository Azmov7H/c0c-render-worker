/**
 * Chunk captions: a chunk job captions the narration that plays during its own window.
 *
 * The bug this covers: a chunk job passed no captions, so the engine fell back to lifting each
 * scene's own sentence. On a 25-scene video with 8 narration sections that meant captions on 8
 * scenes only, none at all for whole minutes in between, and the opening line read twice where the
 * director reused it. The whole-video caption track already exists, so the fix is arithmetic: take
 * the slice of it inside the chunk's window and shift it to chunk-local time.
 */
import { describe, expect, it } from 'vitest';
import {
    captionsForRender,
    chunkStartSec,
    stripSpokenSentences,
    toCinematicFrame,
    windowCaptions,
} from '../src/modules/advertisements/chunk-captions';

const whole = [
    { sceneId: 's1', durationSec: 20 },
    { sceneId: 's2', durationSec: 30 },
    { sceneId: 's3', durationSec: 25 },
    { sceneId: 's4', durationSec: 15 },
];

describe('chunk captions', () => {
    it('starts a chunk at the scenes that precede its first one', () => {
        expect(chunkStartSec(whole, [{ sceneId: 's1' }])).toBe(0);
        expect(chunkStartSec(whole, [{ sceneId: 's3' }])).toBe(50);
        expect(chunkStartSec(whole, [{ sceneId: 's4' }])).toBe(75);
    });

    it('starts at zero when the slice is not a slice of that composition', () => {
        expect(chunkStartSec(whole, [{ sceneId: 'other' }])).toBe(0);
        expect(chunkStartSec([], [{ sceneId: 's3' }])).toBe(0);
    });

    it('keeps the narration of its own window and shifts it to local time', () => {
        const captions = [
            { startSec: 0, endSec: 4, text: 'one' },
            { startSec: 4, endSec: 9, text: 'two' },
            { startSec: 9, endSec: 14, text: 'three' },
        ];
        expect(windowCaptions(captions, 4, 9)).toEqual([
            { startSec: 0, endSec: 5, text: 'two' },
        ]);
    });

    it('clips a line that straddles the window edge instead of dropping it', () => {
        const captions = [
            { startSec: 2, endSec: 6, text: 'across the start' },
            { startSec: 8, endSec: 12, text: 'across the end' },
        ];
        expect(windowCaptions(captions, 4, 10)).toEqual([
            { startSec: 0, endSec: 2, text: 'across the start' },
            { startSec: 4, endSec: 6, text: 'across the end' },
        ]);
    });

    it('covers a whole video without a gap when its chunks are laid end to end', () => {
        const captions = [
            { startSec: 0, endSec: 10, text: 'first' },
            { startSec: 10, endSec: 20, text: 'second' },
            { startSec: 20, endSec: 30, text: 'third' },
        ];
        const first = windowCaptions(captions, 0, 15);
        const second = windowCaptions(captions, 15, 30).map((chunk) => ({
            ...chunk,
            startSec: chunk.startSec + 15,
            endSec: chunk.endSec + 15,
        }));
        const laid = [...first, ...second];
        // A line that straddles the join is read on both sides, so the same words can appear twice;
        // what must never happen is a stretch with no caption at all.
        expect(laid[0].startSec).toBe(0);
        expect(laid[laid.length - 1].endSec).toBe(30);
        for (let i = 1; i < laid.length; i += 1) {
            expect(laid[i].startSec).toBe(laid[i - 1].endSec);
        }
        expect(laid.map((chunk) => chunk.text)).toEqual(['first', 'second', 'second', 'third']);
    });

    it('captions nothing when the whole track is empty', () => {
        expect(windowCaptions([], 0, 100)).toEqual([]);
    });
});

describe('spoken sentences leave the frame when the band carries them', () => {
    const isSentence = (value: unknown) => {
        const text = String(value ?? '').trim();
        return text.length > 60 && /\s/u.test(text);
    };
    const layer = (text: string) => ({ type: 'text' as const, text });
    const scene = (layers: ReturnType<typeof layer>[]) => ({ sceneId: 's1', durationSec: 10, layers });
    const motion = (scenes: ReturnType<typeof scene>[]) =>
        ({ scenes, totalDurationSec: 10, contentLanguage: 'ar', direction: 'rtl' }) as never;

    it('drops a sentence that the caption band also draws, and keeps the short type', () => {
        const long = 'ليلة 26 أبريل سنة 1986 كان فيه اختبار روتيني في مفاعل تشيرنوبل رقم أربعة ومكانش فيه حد متوقع اللي حصل';
        const stripped = stripSpokenSentences(motion([scene([layer('تشيرنوبل'), layer(long)])]), isSentence);
        expect(stripped.removed).toBe(1);
        expect(stripped.motion.scenes[0].layers.map((entry) => entry.text)).toEqual(['تشيرنوبل']);
    });

    it('takes a short spoken line off the picture when the caption says the same words', () => {
        const headline = 'هل تعلم أن قطرة المطر التي تشربها';
        const stripped = stripSpokenSentences(
            motion([scene([layer(headline), layer('1986')])]),
            isSentence,
            ['هل تعلم أن قطرة المطر التي تشربها؟']
        );
        expect(stripped.removed).toBe(1);
        expect(stripped.motion.scenes[0].layers.map((entry) => entry.text)).toEqual(['1986']);
    });

    it('takes a fragment of a split spoken line off the picture too', () => {
        // The Nagasaki headline was two layers: the long first half and «التي تشربها». Removing only
        // the long one left the fragment over the photograph, saying what the band already said.
        const stripped = stripSpokenSentences(
            motion([scene([layer('التي تشربها')])]),
            isSentence,
            ['هل تعلم أن قطرة المطر التي تشربها؟']
        );
        expect(stripped.removed).toBe(1);
    });

    it('keeps a short term that the narration does not say', () => {
        const stripped = stripSpokenSentences(
            motion([scene([layer('Curiosity')])]),
            isSentence,
            ['هل تعلم أن قطرة المطر التي تشربها؟']
        );
        expect(stripped.removed).toBe(0);
    });

    it('leaves a composition with no sentence untouched, and reports nothing removed', () => {
        const original = motion([scene([layer('1986')])]);
        const stripped = stripSpokenSentences(original, isSentence);
        expect(stripped.removed).toBe(0);
        expect(stripped.motion).toBe(original);
    });
});

describe('the frame a caption band leaves behind', () => {
    const layerOf = (value: Record<string, unknown>) => value as never;
    const sceneOf = (layers: never[]) => ({ sceneId: 's1', durationSec: 10, layers }) as never;
    const motionOf = (scenes: never[]) => ({ schemaVersion: 'motion.v1', contentLanguage: 'ar', scenes }) as never;

    it('keeps the picture and drops every drawn word and the shapes that backed them', () => {
        const original = motionOf([
            sceneOf([
                layerOf({ type: 'background' }),
                layerOf({ type: 'image' }),
                layerOf({ type: 'shape' }),
                layerOf({ type: 'shape' }),
                layerOf({ type: 'text', role: 'badge', text: 'حادثة ناجازاكي' }),
                layerOf({ type: 'text', role: 'badge', text: '1/4' }),
                layerOf({ type: 'text', role: 'label', text: 'Hook' }),
                layerOf({ type: 'text', role: 'headline', text: 'هل تعلم أن قطرة المطر' }),
                layerOf({ type: 'line' }),
                layerOf({ type: 'icon' }),
            ]),
        ]);
        const framed = toCinematicFrame(original);
        expect(framed.removed).toBe(8);
        expect(framed.motion.scenes[0].layers.map((entry) => entry.type)).toEqual(['background', 'image']);
    });

    it('keeps a term chip when one is there', () => {
        const framed = toCinematicFrame(
            motionOf([sceneOf([layerOf({ type: 'image' }), layerOf({ type: 'text', role: 'chip', text: 'Curiosity' })])])
        );
        expect(framed.removed).toBe(0);
    });
});

describe('what the engine is told when the ad switched captions off', () => {
    it('passes false, not an empty list, so no band is drawn and nothing falls back', () => {
        // An empty list is read by the engine as "the caller never asked", and it then draws the
        // sentences it lifted off the frame - which is how a switched-off caption came back as
        // narration on the picture.
        expect(captionsForRender(false, [{ startSec: 0, endSec: 2, text: 'a line' }])).toBe(false);
        expect(captionsForRender(false, [])).toBe(false);
    });

    it('passes the chunks through when captions are on', () => {
        const chunks = [{ startSec: 0, endSec: 2, text: 'a line' }];
        expect(captionsForRender(true, chunks)).toBe(chunks);
        expect(captionsForRender(true, [])).toEqual([]);
    });
});
