import { describe, expect, it } from 'vitest';
import { createHash } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';

import { SCENES_ENGINE_FILES, SCENES_ENGINE_VERSION } from '../src/modules/advertisements/scenes-version';

const DIRECTORY = join(process.cwd(), 'src', 'modules', 'advertisements');

/**
 * The scenes render half is committed in this repository and in the API. This test is what stops
 * the two from drifting: it recomputes the digest over the files on disk and compares it with the
 * version both repositories carry. An edit here without a matching bump fails here; an edit in the
 * API without one fails there.
 */
describe('the scenes engine copy', () => {
    it('matches the version the API carries', () => {
        const digest = createHash('sha256');
        for (const file of SCENES_ENGINE_FILES) {
            const fileDigest = createHash('sha256').update(readFileSync(join(DIRECTORY, file))).digest('hex');
            digest.update(`${file}:${fileDigest}\n`);
        }
        const actual = digest.digest('hex').slice(0, 16);

        expect(
            actual,
            `The scenes files changed. If this change belongs in both repositories, set SCENES_ENGINE_VERSION to ${actual} in both.`
        ).toBe(SCENES_ENGINE_VERSION);
    });
});
