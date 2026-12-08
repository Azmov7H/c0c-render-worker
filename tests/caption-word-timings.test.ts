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
    it('come from the spoken words, and end on the pause between them', () => {
        const chunks = buildCaptionChunks(segments, timings);
        // The speaker pauses for 1.4 s between اثنان and ثلاثة, which is where the line ends, so the
        // two words either side of the pause are never drawn as one line.
        expect(chunks.map((chunk) => chunk.text)).toEqual(['واحد اثنان', 'ثلاثة أربعة']);
        expect(chunks[0].startSec).toBe(10.1);
        expect(chunks[0].endSec).toBe(11.2);
        expect(chunks[1].startSec).toBe(12.6);
        expect(chunks[1].endSec).toBe(13.7);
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
