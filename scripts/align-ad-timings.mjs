/**
 * Time one advertisement's uploaded narration, once, and write the measured word timings onto it.
 *
 * The render guard refuses an uploaded voice-over that has no word timings, and the product's own
 * analysis cannot produce them (it splits the narration proportionally). Until alignment runs at
 * upload, this is the one-off path: it takes an advertisement, finds the narration it actually
 * renders, aligns the script against it with the same aligner a render uses, and - only with
 * ALIGN_WRITE=1 - writes the measured words onto the advertisement's audioAnalysis.
 *
 * It prints what it is about to write before it writes anything, and it prints the stretches it
 * could not place, because a caption caveat has to be stated rather than discovered.
 */
import { createWriteStream, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { connectDatabase, disconnectDatabase } from '../dist/core/database/connection.js';
import { AdvertisementProject } from '../dist/modules/advertisements/advertisements.model.js';
import { AudioSuggestion } from '../dist/modules/audio/audio.model.js';
import { Project } from '../dist/modules/projects/projects.model.js';
import { alignNarrationForRender, scriptWordsOf } from '../dist/modules/audio/align-for-render.js';

const WRITE = process.env.ALIGN_WRITE === '1';
const adId = process.env.ALIGN_AD_ID ?? '';
const titleNeedle = process.env.ALIGN_PROJECT_TITLE ?? '';
const budgetMs = Number(process.env.ALIGN_BUDGET_MS ?? 900_000);
const cacheDir = process.env.ALIGN_MODEL_CACHE ?? join(tmpdir(), 'align-model-cache');

if (!adId && !titleNeedle) {
    console.error('ALIGN_AD_ID or ALIGN_PROJECT_TITLE is required');
    process.exit(1);
}

const summarizeGaps = (words) => {
    const gaps = [];
    for (let i = 1; i < words.length; i += 1) {
        const hole = words[i].startSec - words[i - 1].endSec;
        if (hole > 0.5) gaps.push({ after: words[i - 1].token, holeSec: Number(hole.toFixed(2)) });
    }
    return gaps;
};

await connectDatabase();

let ad = null;
if (adId) {
    ad = await AdvertisementProject.findById(adId).lean();
} else {
    const projects = await Project.find({ title: new RegExp(titleNeedle, 'i'), isDeleted: false })
        .select('_id title')
        .lean();
    console.log(`ALIGN-AD projects matching "${titleNeedle}": ${projects.map((p) => `${p._id} ${p.title}`).join(' | ') || 'none'}`);
    if (projects.length) {
        const candidates = await AdvertisementProject.find({
            projectId: { $in: projects.map((p) => p._id) },
            isDeleted: false,
        })
            .sort({ updatedAt: -1 })
            .limit(5)
            .lean();
        for (const candidate of candidates) {
            console.log(
                `ALIGN-AD candidate ${candidate._id} voiceSource=${candidate.voiceSource} updated=${candidate.updatedAt?.toISOString?.() ?? ''} words=${(candidate.audioAnalysis?.wordTimings ?? []).length}`
            );
        }
        ad = candidates.find((candidate) => candidate.voiceSource === 'existing') ?? candidates[0] ?? null;
    }
}

if (!ad) {
    console.error('no advertisement found');
    await disconnectDatabase();
    process.exit(1);
}

const project = await Project.findById(ad.projectId)
    .select('title language dialect platform contentFormat tone durationSeconds idea description topic')
    .lean();
const audio = ad.audioAssetId
    ? await AudioSuggestion.findById(ad.audioAssetId).lean()
    : await AudioSuggestion.findOne({ projectId: ad.projectId, isDeleted: false }).sort({ createdAt: -1 }).lean();

// A one-field correction, for the advertisements ad creation stamped "existing" because the
// project's generated voice-over already existed. It prints both sides and touches nothing else.
const SET_VOICE_SOURCE = process.env.ALIGN_SET_VOICESOURCE ?? '';
if (SET_VOICE_SOURCE) {
    const audioRow = ad.audioAssetId ? await AudioSuggestion.findById(ad.audioAssetId).select('source assetType').lean() : null;
    console.log(
        `ALIGN-FIX before ad=${ad._id} voiceSource=${ad.voiceSource} audioRow=${audioRow ? `${audioRow.assetType ?? 'none'}/${audioRow.source ?? 'none'}` : 'none'}`
    );
    if (!audioRow || audioRow.source !== SET_VOICE_SOURCE) {
        console.error(
            `ALIGN-FIX refused: the narration row's source is ${audioRow?.source ?? 'missing'}, not ${SET_VOICE_SOURCE}. Nothing written.`
        );
        await disconnectDatabase();
        process.exit(1);
    }
    await AdvertisementProject.updateOne({ _id: ad._id }, { $set: { voiceSource: SET_VOICE_SOURCE } });
    const after = await AdvertisementProject.findById(ad._id).select('voiceSource').lean();
    console.log(`ALIGN-FIX after ad=${ad._id} voiceSource=${after?.voiceSource ?? 'missing'}`);
    await disconnectDatabase();
    process.exit(0);
}

const analysis = ad.audioAnalysis ?? {};
const DIAGNOSE_ONLY = process.env.ALIGN_DIAGNOSE_ONLY === '1';
if (DIAGNOSE_ONLY) {
    const audioRows = await AudioSuggestion.find({ projectId: ad.projectId, isDeleted: false })
        .select('_id assetType source format durationSeconds createdAt fileUrl')
        .sort({ createdAt: -1 })
        .limit(5)
        .lean();
    console.log(
        'ALIGN-DIAG ' +
            JSON.stringify({
                adId: String(ad._id),
                projectId: String(ad.projectId),
                projectTitle: project?.title ?? null,
                projectLanguage: project?.language ?? null,
                projectDialect: project?.dialect ?? null,
                projectPlatform: project?.platform ?? null,
                projectFormat: project?.contentFormat ?? null,
                projectTone: project?.tone ?? null,
                ideaHead: String(project?.idea ?? '').slice(0, 120),
                descriptionHead: String(project?.description ?? '').slice(0, 120),
                status: ad.status,
                voiceSource: ad.voiceSource,
                audioAssetId: ad.audioAssetId ? String(ad.audioAssetId) : null,
                voiceoverRecord: ad.voiceover
                    ? {
                          keys: Object.keys(ad.voiceover),
                          segments: Array.isArray(ad.voiceover.segments) ? ad.voiceover.segments.length : null,
                          durationSec: ad.voiceover.durationSec ?? null,
                          provider: ad.voiceover.provider ?? null,
                          voiceId: ad.voiceover.voiceId ?? null,
                      }
                    : null,
                audioAnalysis: ad.audioAnalysis
                    ? {
                          keys: Object.keys(ad.audioAnalysis),
                          segments: Array.isArray(analysis.segments) ? analysis.segments.length : null,
                          wordTimings: Array.isArray(analysis.wordTimings) ? analysis.wordTimings.length : null,
                          wordTimingSource: analysis.wordTimingSource ?? null,
                          durationSource: analysis.durationSource ?? null,
                          totalDurationSec: analysis.totalDurationSec ?? null,
                      }
                    : null,
                hasComposition: Boolean(ad.motionProject),
                renderStale: ad.renderStale,
                createdAt: ad.createdAt?.toISOString?.() ?? null,
                updatedAt: ad.updatedAt?.toISOString?.() ?? null,
                audioRows: audioRows.map((row) => ({
                    id: String(row._id),
                    assetType: row.assetType ?? null,
                    source: row.source ?? null,
                    format: row.format ?? null,
                    durationSeconds: row.durationSeconds ?? null,
                    createdAt: row.createdAt?.toISOString?.() ?? null,
                    hasFile: Boolean(row.fileUrl),
                })),
            })
    );
    await disconnectDatabase();
    process.exit(0);
}
const segments = Array.isArray(analysis.segments) ? analysis.segments : [];
const scriptWords = scriptWordsOf(segments);
console.log(
    `ALIGN-AD ad=${ad._id} project="${project?.title ?? ''}" voiceSource=${ad.voiceSource} audio=${audio?._id ?? 'none'} url=${audio?.fileUrl ? new URL(audio.fileUrl).host : 'none'} segments=${segments.length} scriptWords=${scriptWords.length} existingWordTimings=${(analysis.wordTimings ?? []).length} write=${WRITE}`
);

if (!audio?.fileUrl) {
    console.error('the advertisement has no narration file to analyse');
    await disconnectDatabase();
    process.exit(1);
}
if (scriptWords.length < 2) {
    console.error('the advertisement has no analysis segments to align against; run analyse-audio first');
    await disconnectDatabase();
    process.exit(1);
}

const dir = join(tmpdir(), 'align-ad');
mkdirSync(dir, { recursive: true });
const extension = new URL(audio.fileUrl).pathname.split('.').pop()?.slice(0, 5) || 'mp3';
const narrationPath = join(dir, `narration.${extension}`);
const response = await fetch(audio.fileUrl);
if (!response.ok || !response.body) {
    console.error(`narration download failed: ${response.status}`);
    await disconnectDatabase();
    process.exit(1);
}
await pipeline(Readable.fromWeb(response.body), createWriteStream(narrationPath));

const started = Date.now();
let aligned = null;
try {
    aligned = await alignNarrationForRender({
        narrationPath,
        segments,
        cacheDir,
        budgetMs,
        model: 'medium',
    });
} catch (error) {
    console.error(`ALIGN-AD alignment threw: ${error instanceof Error ? error.message : String(error)}`);
}
const wallMs = Date.now() - started;

if (!aligned) {
    console.error(`ALIGN-AD no measured words came back (wallMs=${wallMs}); nothing written`);
    await disconnectDatabase();
    process.exit(1);
}

const gaps = summarizeGaps(aligned.wordTimings);
const unplaced = Math.max(0, scriptWords.length - aligned.wordTimings.length);
console.log(
    'ALIGN-AD result ' +
        JSON.stringify({
            adId: String(ad._id),
            wallMs,
            model: aligned.provenance.alignmentModel,
            reason: aligned.provenance.alignmentModelReason,
            coverage: aligned.coverage,
            wordsWritten: aligned.wordTimings.length,
            scriptWords: scriptWords.length,
            unplacedWords: unplaced,
            gapsOverHalfSecond: gaps.length,
            worstGaps: gaps.sort((a, b) => b.holeSec - a.holeSec).slice(0, 5),
            firstWord: aligned.wordTimings[0] ?? null,
            lastWord: aligned.wordTimings[aligned.wordTimings.length - 1] ?? null,
        })
);

if (!WRITE) {
    console.log('ALIGN-AD dry run: nothing saved. Re-run with ALIGN_WRITE=1 to write these timings.');
} else {
    await AdvertisementProject.updateOne(
        { _id: ad._id },
        {
            $set: {
                'audioAnalysis.wordTimings': aligned.wordTimings,
                'audioAnalysis.wordTimingSource': 'measured',
            },
        }
    );
    const after = await AdvertisementProject.findById(ad._id).select('audioAnalysis').lean();
    console.log(`ALIGN-AD saved: wordTimings now ${(after?.audioAnalysis?.wordTimings ?? []).length} on ad ${ad._id}`);
}

await disconnectDatabase();
