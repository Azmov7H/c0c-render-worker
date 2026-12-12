import { describe, expect, it } from 'vitest';
import { createHash } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';

import {
    SCENES_ENGINE_FILES,
    SCENES_ENGINE_VERSION,
    SCENES_ENGINE_VERSION_HISTORY,
    SCENES_ENGINE_VERSION_PREVIOUS,
} from '../src/modules/advertisements/scenes-version';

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

/**
 * The version a job may be one release behind on is read from the recorded history, not typed in
 * beside it. These checks are what keep that history honest: the head is the engine on disk, the
 * entry under it is a real earlier version, and no entry is repeated.
 */
describe('the recorded version history', () => {
    it('has the shipped version at its head', () => {
        expect(SCENES_ENGINE_VERSION_HISTORY[0]).toBe(SCENES_ENGINE_VERSION);
    });

    it('accepts one version back, and that version is the one before the head', () => {
        expect(SCENES_ENGINE_VERSION_PREVIOUS).toBe(SCENES_ENGINE_VERSION_HISTORY[1]);
        expect(SCENES_ENGINE_VERSION_PREVIOUS).not.toBe(SCENES_ENGINE_VERSION);
    });

    it('is a list of distinct 16-character digests', () => {
        for (const version of SCENES_ENGINE_VERSION_HISTORY) {
            expect(version).toMatch(/^[0-9a-f]{16}$/);
        }
        expect(new Set(SCENES_ENGINE_VERSION_HISTORY).size).toBe(SCENES_ENGINE_VERSION_HISTORY.length);
    });
});
