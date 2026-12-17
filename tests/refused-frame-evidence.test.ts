import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { grabFrame } from '../src/modules/advertisements/render.worker';

/**
 * A refusal has to carry the frame it refused, or it costs a render and tells nobody anything.
 *
 * On 17 Dec a SCENE_BLANK refusal arrived with no frame and no reason, and the scene's cause waited
 * for another render. The grab says why it failed now, and this pins both halves: a frame comes out
 * of a real encoded file, and a file that cannot be read says so instead of returning nothing.
 */
const dir = mkdtempSync(join(tmpdir(), 'refused-frame-'));
const video = join(dir, 'clip.mp4');

describe('the frame a refusal carries', () => {
    it('takes a frame out of an encoded file', async () => {
        execFileSync('ffmpeg', [
            '-y', '-v', 'error',
            '-f', 'lavfi', '-i', 'color=c=0x303030:s=320x180:r=10:d=2',
            '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-preset', 'ultrafast', video,
        ]);
        const grabbed = await grabFrame(video, 1);
        expect(grabbed.frame?.length ?? 0).toBeGreaterThan(200);
        expect(grabbed.reason).toBe('');
    }, 60_000);

    it('says why when it cannot', async () => {
        const grabbed = await grabFrame(join(dir, 'missing.mp4'), 1);
        expect(grabbed.frame).toBeNull();
        expect(grabbed.reason.length).toBeGreaterThan(0);
    }, 60_000);
});
