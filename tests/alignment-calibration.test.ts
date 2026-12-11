import { describe, expect, it } from 'vitest';

import {
    ALIGNMENT_CALIBRATIONS,
    alignmentCalibrationId,
    applyAlignmentCalibration,
    type AlignmentCalibration,
} from '../src/modules/audio/alignment-calibration';

const measured: AlignmentCalibration = {
    shiftMs: 297,
    p10Ms: 250,
    p90Ms: 340,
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
    it('ships with nothing measured, so no language is moved by an unvalidated number', () => {
        expect(ALIGNMENT_CALIBRATIONS).toEqual({});
        const applied = applyAlignmentCalibration(words, { model: 'medium', language: 'ar' });
        expect(applied.wordTimings).toEqual(words);
        expect(applied.calibrationMs).toBe(0);
        expect(applied.calibrationId).toBeUndefined();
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
