import { describe, expect, it } from 'vitest';

import {
    ALIGNMENT_CALIBRATIONS,
    alignmentCalibrationId,
    applyAlignmentCalibration,
    type AlignmentCalibration,
} from '../src/modules/audio/alignment-calibration';

const measured: AlignmentCalibration = {
    shiftMs: 297,
    minMs: 250,
    maxMs: 340,
    measuredAt: '2026-12-11T06:00:00.000Z',
    method: 'energy onsets in the narration, five narrations',
    narrations: 5,
};
const table = { medium: { ar: measured } };
const words = [
    { token: 'أول', startSec: 0.1, endSec: 0.6 },
    { token: 'ثاني', startSec: 0.6, endSec: 1.4 },
];

describe('the alignment calibration', () => {
    it('moves Arabic on the model that was measured, and leaves every unmeasured language alone', () => {
        const applied = applyAlignmentCalibration(words, { model: 'medium', language: 'ar' });
        expect(applied.calibrationMs).toBe(270);
        expect(applied.calibrationId).toBe('medium-ar-2026-12-10');
        // 270 ms earlier than the model reported, which is the whole point of the entry.
        expect(applied.wordTimings[1].startSec).toBeCloseTo(0.33, 3);
        // The same narration in a language nobody measured is not moved by another language's number.
        const english = applyAlignmentCalibration(words, { model: 'medium', language: 'en' });
        expect(english.wordTimings).toEqual(words);
        expect(english.calibrationMs).toBe(0);
        expect(english.calibrationId).toBeUndefined();
    });

    it('applies the language entry to a regional tag, so ar-EG is not silently uncalibrated', () => {
        const applied = applyAlignmentCalibration(words, { model: 'medium', language: 'ar-EG' });
        expect(applied.calibrationMs).toBe(270);
        expect(applied.calibrationId).toBe('medium-ar-2026-12-10');
    });

    it('records beside every entry what it was measured against and how many narrations it came from', () => {
        const entries = Object.entries(ALIGNMENT_CALIBRATIONS).flatMap(([model, byLanguage]) =>
            Object.entries(byLanguage).map(([language, entry]) => ({ model, language, entry }))
        );
        expect(entries.length).toBeGreaterThan(0);
        for (const { model, language, entry } of entries) {
            expect(language).toBe('ar');
            expect(Number.isFinite(entry.shiftMs)).toBe(true);
            expect(entry.shiftMs).toBeGreaterThan(0);
            // The spread has to bracket the median, or one of the three numbers is not what it says.
            expect(entry.minMs).toBeLessThanOrEqual(entry.shiftMs);
            expect(entry.maxMs).toBeGreaterThanOrEqual(entry.shiftMs);
            // Anchors, not the provider's own timestamps: that is the method the design asks for.
            expect(entry.method.toLowerCase()).toContain('onset');
            expect(entry.narrations).toBeGreaterThanOrEqual(1);
            expect(Number.isNaN(Date.parse(entry.measuredAt))).toBe(false);
            expect(alignmentCalibrationId(model, language, entry)).toContain(model);
        }
    });

    it('moves the boundaries by the measured shift and names the entry it used', () => {
        const applied = applyAlignmentCalibration(words, { model: 'medium', language: 'AR', table });
        expect(applied.calibrationMs).toBe(297);
        expect(applied.calibrationId).toBe('medium-ar-2026-12-11');
        expect(applied.wordTimings[1].startSec).toBeCloseTo(0.303, 3);
        expect(applied.wordTimings[1].endSec).toBeCloseTo(1.103, 3);
    });

    it('never puts a word before zero or behind its own start', () => {
        const applied = applyAlignmentCalibration([{ token: 'أول', startSec: 0.1, endSec: 0.2 }], {
            model: 'medium',
            language: 'ar',
            table,
        });
        expect(applied.wordTimings[0].startSec).toBe(0);
        expect(applied.wordTimings[0].endSec).toBeGreaterThanOrEqual(0);
    });

    it('leaves a language nobody measured exactly where the model put it', () => {
        const applied = applyAlignmentCalibration(words, { model: 'medium', language: 'en', table });
        expect(applied.wordTimings).toEqual(words);
        expect(applied.calibrationMs).toBe(0);
        const other = applyAlignmentCalibration(words, { model: 'small', language: 'ar', table });
        expect(other.wordTimings).toEqual(words);
    });

    it('keeps the id readable, so a stored analysis says which constant moved it', () => {
        expect(alignmentCalibrationId('medium', 'ar', measured)).toBe('medium-ar-2026-12-11');
    });
});
