/**
 * Cut the fixture into overlapping windows for a transcriber that wants one file per window.
 *
 * The in-process arms decode windows from the same PCM buffer; whisper.cpp takes a file, so the
 * windows have to exist on disk. Same window length and step as the in-process arms, so the two are
 * comparable. Also writes each window's own script text next to it, for a window-local prompt.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const OUT = process.env.WIN_DIR ?? '/tmp/wins';
const WIN = Number(process.env.ASR_WIN ?? 30);
const OVERLAP = Number(process.env.ASR_OVERLAP ?? 2);
const STEP = Math.max(1, WIN - OVERLAP);
const script = JSON.parse(readFileSync('fixtures/asr/script.json', 'utf8'));
const rate = script.words.length / script.durationSec;

const buf = readFileSync('fixtures/asr/narration16k.wav');
const header = buf.subarray(0, 44);
const pcm = new Int16Array(buf.buffer, buf.byteOffset + 44, (buf.length - 44) / 2);
mkdirSync(OUT, { recursive: true });

let count = 0;
const starts = [];
for (let start = 0; start < script.durationSec; start += STEP) {
    const dur = Math.min(WIN, script.durationSec - start);
    const from = Math.floor(start * 16000);
    const to = Math.min(pcm.length, Math.floor((start + dur) * 16000));
    const slice = pcm.subarray(from, to);
    const out = Buffer.alloc(44 + slice.length * 2);
    header.copy(out, 0);
    out.writeUInt32LE(36 + slice.length * 2, 4);
    out.writeUInt32LE(slice.length * 2, 40);
    Buffer.from(slice.buffer, slice.byteOffset, slice.length * 2).copy(out, 44);
    const name = `win${String(count).padStart(3, '0')}`;
    writeFileSync(`${OUT}/${name}.wav`, out);
    const first = Math.floor(start * rate);
    const words = Math.ceil(dur * rate);
    writeFileSync(`${OUT}/${name}.txt`, script.words.slice(Math.max(0, first - 2), first + words + 2).join(' '));
    starts.push({ name, start, dur });
    count += 1;
}
writeFileSync(`${OUT}/windows.json`, JSON.stringify({ win: WIN, overlap: OVERLAP, step: STEP, starts }, null, 1));
console.log(`WROTE ${count} windows to ${OUT} (win=${WIN}s step=${STEP}s)`);
