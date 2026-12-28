import { describe, expect, it } from 'vitest';

import { failurePatch } from '../src/modules/advertisements/render-queue';

/**
 * A failed render job is finished, and says when.
 *
 * The row carried failedAt alone, so anything reading a job's end from completedAt saw a job that
 * never closed: the ad panel refused every later press with "a generation is running for this video"
 * while the queue held nothing at all.
 */
describe('a failed render job', () => {
    const now = new Date('2026-12-28T14:52:40.351Z');

    it('carries both clocks, so nothing reads it as still running', () => {
        expect(failurePatch(now)).toEqual({
            status: 'failed',
            failedAt: now,
            completedAt: now,
            'progress.stage': 'failed',
        });
    });
});
