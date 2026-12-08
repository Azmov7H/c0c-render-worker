import { describe, expect, it } from 'vitest';

import { buildCaptionChunks } from '../src/modules/advertisements/motion-engine';

const segments = [{ startSec: 10, endSec: 14, text: 'واحد اثنان ثلاثة أربعة' }];
const timings = [
    { token: 'واحد', startSec: 10.1, endSec: 10.6 },
    { token: 'اثنان', startSec: 10.7, endSec: 11.2 },
    { token: 'ثلاثة', startSec: 12.6, endSec: 13.1 },
    { token: 'أربعة', startSec: 13.2, endSec: 13.7 },
];

describe('caption line windows', () => {
    it('come from the spoken words, not from an even share of the segment', () => {
        const [line] = buildCaptionChunks(segments, timings);
        expect(line.startSec).toBe(10.1);
        expect(line.endSec).toBe(13.7);
    });

    it('fall back to the even share when no timing was supplied', () => {
        const [line] = buildCaptionChunks(segments);
        expect(line.startSec).toBe(10);
        expect(line.endSec).toBe(14);
    });

    it('fall back for a segment whose words match no token', () => {
        const [line] = buildCaptionChunks(segments, [{ token: 'شيء آخر', startSec: 10.1, endSec: 10.6 }]);
        expect(line.startSec).toBe(10);
    });
});
