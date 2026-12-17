import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { validateRenderedVideo } from '../src/modules/advertisements/render-validation';

/**
 * The guard that has to catch a scene drawing nothing, now that the ink percentage is a measurement
 * rather than a pass mark.
 *
 * Two films, both six seconds at 1280x720, both on the brand's own ground rather than black so the
 * black-frame check cannot see them:
 *  - one holds nothing at all;
 *  - one holds nothing in the picture but carries a caption moving along the bottom of the frame,
 *    which is the real shape of the fault: an empty card under a moving caption reads as a video.
 * The flat-run check has to refuse both, or the floor cannot go.
 */
const dir = mkdtempSync(join(tmpdir(), 'empty-guard-'));

const build = (name: string, filter: string): string => {
    const out = join(dir, `${name}.mp4`);
    execFileSync('ffmpeg', [
        '-y', '-v', 'error',
        '-f', 'lavfi', '-i', 'color=c=0x303030:s=1280x720:r=30:d=6',
        '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo',
        '-vf', filter,
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'ultrafast',
        '-c:a', 'aac', '-shortest', out,
    ]);
    return out;
};

const drew = "drawbox=x=100:y=100:w=300:h=300:color=white:t=fill:enable='lt(t,1.5)',drawbox=x=800:y=380:w=300:h=300:color=white:t=fill:enable='gt(t,4)'";

const options = {
    expectedWidth: 1280,
    expectedHeight: 720,
    expectedFps: 30,
    expectedDurationSec: 6,
    expectAudio: true,
    sceneBoundarySec: [2, 4],
    timeoutMs: 60_000,
};

describe('a scene that draws nothing', () => {
    it('is refused when the picture draws something and then nothing', async () => {
        const path = build('flat', drew);
        await expect(validateRenderedVideo(path, options)).rejects.toMatchObject({ code: 'EMPTY_FRAMES' });
    }, 120_000);

    it('is refused when only the caption band moves', async () => {
        // A caption sliding along the foot: outside the band the guard measures, so the picture is
        // still one colour and the film still looks like a video to a viewer who is not looking.
        const path = build(
            'caption-only',
            drew + ",drawbox=x='mod(t*400,1280)':y=650:w=240:h=50:color=white:t=fill"
        );
        await expect(validateRenderedVideo(path, options)).rejects.toMatchObject({ code: 'EMPTY_FRAMES' });
    }, 120_000);
});
