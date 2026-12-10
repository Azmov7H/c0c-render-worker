// Transcribe the Edge narration once, whole file, word timestamps, for one model.
// The comparison in fixtures/asr/edge/compare.mjs is what reads the result.
import { readFileSync, writeFileSync } from 'node:fs';
import { pipeline } from '@huggingface/transformers';

const WAV = process.env.ASR_WAV ?? 'fixtures/asr/edge/narration16k.wav';
const MODEL = process.env.ASR_MODEL ?? 'Xenova/whisper-base';
const OUT = process.env.ASR_OUT ?? 'fixtures/asr/edge/words-runner.json';

const buf = readFileSync(WAV);
const pcm = new Int16Array(buf.buffer, buf.byteOffset + 44, (buf.length - 44) / 2);
const rate = 16000;
const audioSec = pcm.length / rate;
const audio = Float32Array.from(pcm, (v) => v / 32768);

const t0 = Date.now();
const asr = await pipeline('automatic-speech-recognition', MODEL, { dtype: 'q8' });
const loadMs = Date.now() - t0;

const t1 = Date.now();
const out = await asr(audio, {
    language: 'ar',
    task: 'transcribe',
    return_timestamps: 'word',
    chunk_length_s: 30,
    stride_length_s: 0,
});
const decodeMs = Date.now() - t1;

const words = (out.chunks ?? []).map((c) => ({
    text: String(c.text),
    startSec: c.timestamp[0],
    endSec: c.timestamp[1] ?? c.timestamp[0],
}));

writeFileSync(OUT, `${JSON.stringify({
    model: MODEL,
    audioSec: +audioSec.toFixed(2),
    loadMs,
    decodeMs,
    rtf: +(decodeMs / 1000 / audioSec).toFixed(3),
    total: audioSec,
    words,
}, null, 2)}\n`);
console.log(`${MODEL}: ${words.length} words, load ${loadMs}ms, decode ${decodeMs}ms, rtf ${(decodeMs / 1000 / audioSec).toFixed(3)}`);
