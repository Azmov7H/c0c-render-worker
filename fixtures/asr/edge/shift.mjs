// Is the alignment's lateness a constant shift or a dilation? A pure shift means the
// durations are right and one correction per model would remove it.
//   node fixtures/asr/edge/shift.mjs whisper-medium-words.json shift-medium.json
import { readFileSync, writeFileSync } from 'node:fs';
import { alignScriptToTranscript, normalizeWord } from '../../../dist/modules/audio/script-align.js';

const here = new URL('.', import.meta.url).pathname;
const transcript = JSON.parse(readFileSync(`${here}${process.argv[2]}`, 'utf8'));
const outPath = `${here}${process.argv[3]}`;
const script = JSON.parse(readFileSync(`${here}../script.json`, 'utf8')).words.slice(0, 120);
const edge = JSON.parse(readFileSync(`${here}words.json`, 'utf8'));
const aligned = alignScriptToTranscript(script, transcript.words, Math.max(edge.words.at(-1).endSec, transcript.total));

const rows = [];
let p = 0;
for (let s = 0; s < script.length; s += 1) {
    const key = normalizeWord(script[s]);
    for (let q = p; q < edge.words.length; q += 1) {
        if (normalizeWord(edge.words[q].text) === key) {
            const w = aligned.words[s];
            if (w.source === 'transcript') {
                rows.push({
                    t: edge.words[q].startSec,
                    startDiff: w.startSec - edge.words[q].startSec,
                    durDiff: (w.endSec - w.startSec) - (edge.words[q].endSec - edge.words[q].startSec),
                });
            }
            p = q + 1;
            break;
        }
    }
}
const med = (a) => { const v = [...a].sort((x, y) => x - y); return Math.round(v[Math.floor(v.length / 2)] * 1000); };
const half = Math.floor(rows.length / 2);
const out = {
    model: transcript.model,
    paired: rows.length,
    durationDiffMedianMs: med(rows.map((r) => r.durDiff)),
    startDiffMedianMs: med(rows.map((r) => r.startDiff)),
    startDiffFirstHalfMs: med(rows.slice(0, half).map((r) => r.startDiff)),
    startDiffSecondHalfMs: med(rows.slice(half).map((r) => r.startDiff)),
    note: 'startDiff is aligned minus provider. Durations matching within a few ms while starts differ means a constant shift, not a dilation.',
};
writeFileSync(outPath, `${JSON.stringify(out, null, 2)}\n`);
console.log(JSON.stringify(out));
