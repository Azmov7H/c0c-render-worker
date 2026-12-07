/**
 * The audio mix for a render, kept out of the worker loop so it can be reasoned about and tested on
 * its own: a list of tracks in, one ffmpeg filter graph out.
 *
 * Every layer is trimmed to the video, delayed by its own offset plus the branded intro, and given
 * its own volume, then the layers are summed and limited.
 */
export interface AudioLayer {
    path: string;
    volume: number;
    delayMs: number;
}

export const buildAudioMixArgs = (
    layers: AudioLayer[],
    durationSec: number,
    introSec = 0
): { inputs: string[]; filter?: string; outputs: string[] } => {
    if (layers.length === 0) {
        return { inputs: [], outputs: ['-an'] };
    }
    const trimSec = Math.max(0.1, durationSec).toFixed(3);
    const streams = layers.map((layer, index) => {
        const input = index + 1;
        const delay = Math.max(0, Math.round(layer.delayMs + introSec * 1000));
        return `[${input}:a]atrim=0:${trimSec},asetpts=PTS-STARTPTS,volume=${layer.volume.toFixed(3)},adelay=${delay}|${delay}[a${index}]`;
    });
    const labels = layers.map((_, index) => `[a${index}]`).join('');
    const filter = [
        ...streams,
        // normalize=0 is load-bearing: amix divides every input by the number of inputs, so each
        // extra layer (music, an effect, the scene cues) used to quieten the narration by 6dB. The
        // limiter under it is what keeps the sum inside the ceiling instead.
        `${labels}amix=inputs=${layers.length}:duration=longest:dropout_transition=0:normalize=0,alimiter=limit=0.95,apad,atrim=0:${trimSec},asetpts=PTS-STARTPTS[aout]`,
    ].join(';');
    return {
        inputs: layers.flatMap((layer) => ['-i', layer.path]),
        filter,
        outputs: ['-map', '0:v:0', '-map', '[aout]', '-c:a', 'aac', '-b:a', '192k', '-t', trimSec],
    };
};

