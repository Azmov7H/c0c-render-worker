import { describe, expect, it } from 'vitest';
import { createHash } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';

import { MOTION_ENGINE_FILES, MOTION_ENGINE_VERSION } from '../src/modules/advertisements/motion-version';

const DIRECTORY = join(process.cwd(), 'src', 'modules', 'advertisements');

/**
 * The motion render half is committed here and in the API. This test is what
 * stops the two from drifting: it recomputes the digest over the files on disk
 * and compares it with the version both repositories carry.
 */
describe('the motion engine copy', () => {
    it('matches the version the API carries', () => {
        const digest = createHash('sha256');
        for (const file of MOTION_ENGINE_FILES) {
            const fileDigest = createHash('sha256').update(readFileSync(join(DIRECTORY, file))).digest('hex');
            digest.update(file + ':' + fileDigest + '\n');
        }
        const actual = digest.digest('hex').slice(0, 16);

        expect(
            actual,
            'The motion files changed. If this change belongs in both repositories, set MOTION_ENGINE_VERSION to ' + actual + ' in both.'
        ).toBe(MOTION_ENGINE_VERSION);
    });
});
