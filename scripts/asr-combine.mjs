/**
 * Fold the arms of one matrix run into a single result file.
 *
 * Each arm is measured in its own job, so the numbers arrive as separate artifacts. They are merged
 * here into one committed file, which is the thing a reader can check without paying for the runs.
 */
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';

const dir = 'fixtures/asr/arms';
const fresh = readdirSync(dir)
    .filter((name) => name.endsWith('.json') && !name.endsWith('-probe.json'))
    .map((name) => JSON.parse(readFileSync(`${dir}/${name}`, 'utf8')));
// A later run measures a few arms, not all of them. Keep the arms already recorded so the file
// stays the whole record rather than the last round.
const previous = existsSync('fixtures/asr/eval-result.json')
    ? (JSON.parse(readFileSync('fixtures/asr/eval-result.json', 'utf8')).arms ?? [])
    : [];
const byName = new Map(previous.map((arm) => [arm.arm, arm]));
for (const arm of fresh) byName.set(arm.arm, arm);
const arms = [...byName.values()].sort((a, b) => String(a.arm).localeCompare(String(b.arm)));

const rows = arms.map((arm) => {
    const pass = arm.passes[0] ?? {};
    const strict = pass.variants?.[0] ?? {};
    const adopt = pass.variants?.[1] ?? {};
    const loose = pass.variants?.[2] ?? {};
    const looseAdopt = pass.variants?.[3] ?? {};
    return {
        arm: arm.arm,
        model: arm.model,
        window: arm.window,
        coverage: pass.coverage,
        words: pass.words,
        failedWindows: pass.failed?.length ?? 0,
        retried: pass.retried ?? 0,
        decodeMs: pass.decodeMs,
        wallMs: pass.wallMs,
        rtf: pass.rtf,
        rtfWall: pass.rtfWall,
        gaps: pass.gaps?.count,
        interpolated: strict.interpolated,
        maxGapSec: strict.maxGapSec,
        wordsInGapsOverHalfSecond: strict.wordsInGapsOverHalfSecond,
        adoptCoverage: adopt.coverage,
        adoptAdopted: adopt.adopted,
        adoptMaxGapSec: adopt.maxGapSec,
        looseCoverage: loose.coverage,
        looseAdoptCoverage: looseAdopt.coverage,
        sentencesWithGap: pass.sentences?.withGap,
        sentencesGapOverHalfSecond: pass.sentences?.gapOverHalfSecond,
    };
});

writeFileSync('fixtures/asr/eval-result.json', JSON.stringify({
    generatedAt: new Date().toISOString(),
    fixture: arms[0]?.fixture,
    durationSec: arms[0]?.durationSec,
    scriptWords: arms[0]?.scriptWords,
    packageVersion: arms[0]?.packageVersion,
    note: 'coverage is matched script words over all script words. variants: [0] strict match, [1] strict + gap adoption, [2] looser match (2 edits on words of 4+), [3] both. rtf is decode seconds per audio second; rtfWall includes model load.',
    rows,
    arms,
}, null, 1));
console.log(`WROTE fixtures/asr/eval-result.json with ${rows.length} arms`);
for (const row of rows) {
    console.log(`${row.arm}\t${(row.coverage * 100).toFixed(2)}%\trtf=${row.rtf}\tadopt=${(row.adoptCoverage * 100).toFixed(2)}%\tloose=${(row.looseCoverage * 100).toFixed(2)}%`);
}
