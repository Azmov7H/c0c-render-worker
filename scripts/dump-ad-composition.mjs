/**
 * Print one advertisement's stored composition, exactly as the render will draw it.
 *
 * Read-only. It exists because a rendered frame is evidence of what the engine drew, and the ad
 * record is evidence of what it was given; when a frame looks wrong, the two have to be compared
 * rather than guessed at. It prints which engine drew the ad (`drawnWith`), the version stamps, and
 * every scene layer with its type, role, text and image alt, then the caption segments the band is
 * built from.
 */
import { writeFileSync } from 'node:fs';

import { connectDatabase, disconnectDatabase } from '../dist/core/database/connection.js';
import { AdvertisementProject, AdvertisementRenderJob } from '../dist/modules/advertisements/advertisements.model.js';
import { Project } from '../dist/modules/projects/projects.model.js';

const adId = process.env.DUMP_AD_ID ?? '';
const titleNeedle = process.env.DUMP_PROJECT_TITLE ?? '';

if (!adId && !titleNeedle) {
    console.error('DUMP_AD_ID or DUMP_PROJECT_TITLE is required');
    process.exit(1);
}

await connectDatabase();

let ad = null;
if (adId) {
    ad = await AdvertisementProject.findById(adId).lean();
} else {
    const projects = await Project.find({ title: new RegExp(titleNeedle, 'i'), isDeleted: false })
        .select('_id title language')
        .lean();
    console.log(`DUMP projects matching "${titleNeedle}": ${projects.map((p) => `${p._id} ${p.title}`).join(' | ') || 'none'}`);
    const candidates = projects.length
        ? await AdvertisementProject.find({ projectId: { $in: projects.map((p) => p._id) }, isDeleted: false })
              .sort({ updatedAt: -1 })
              .lean()
        : [];
    ad = candidates[0] ?? null;
}

if (!ad) {
    console.error('no advertisement found');
    await disconnectDatabase();
    process.exit(1);
}

const clip = (value, max) => {
    const text = typeof value === 'string' ? value : '';
    return { length: text.length, head: text.slice(0, max) };
};

const motion = ad.motionProject ?? null;
const scenes = ad.scenesProject ?? null;
const segments = ad.audioAnalysis?.segments ?? [];

console.log(
    `DUMP ad=${ad._id} status=${ad.status} drawnWith=${ad.drawnWith ?? 'unset'} motionVersion=${ad.motionVersion ?? 0} scenesVersion=${ad.scenesVersion ?? 0} compositionHash=${ad.compositionHash ?? 'unset'}`
);
console.log(
    `DUMP engines: motion=${motion ? 'yes' : 'no'} scenes=${scenes ? 'yes' : 'no'} segments=${segments.length} wordTimings=${ad.audioAnalysis?.wordTimings?.length ?? 0} language=${ad.language ?? 'unset'}`
);

console.log(
    `DUMP settings videoStyle=${ad.videoStyle ?? 'unset'} captions=${ad.captions ?? 'unset'} onVideoText=${ad.onVideoText ?? 'unset'} look=${JSON.stringify(ad.look ?? null)} typeface=${ad.typeface ?? 'unset'} aspectRatio=${ad.aspectRatio ?? 'unset'}`
);
console.log(`DUMP draw: drawnWith=${ad.drawnWith ?? 'unset'} reason=${ad.drawFallbackReason ?? 'none'} generatedBy=${ad.motionGeneratedBy ?? 'unset'} fallbackReason=${ad.motionFallbackReason ?? 'none'} renderStale=${ad.renderStale} mp4Url=${ad.mp4Url ? 'yes' : 'no'} posterUrl=${ad.posterUrl ? 'yes' : 'no'}`);

const job = ad.latestRenderJobId
    ? await AdvertisementRenderJob.findById(ad.latestRenderJobId).lean()
    : await AdvertisementRenderJob.findOne({ advertisementId: ad._id }).sort({ createdAt: -1 }).lean();
console.log(
    `DUMP job=${job?._id ?? 'none'} status=${job?.status ?? 'none'} config=${JSON.stringify(job?.config ?? null)} builder=${job?.builder ?? job?.renderPlan?.builder ?? 'unset'}`
);

if (motion) {
    console.log(`DUMP motion contentLanguage=${motion.contentLanguage ?? 'unset'} direction=${motion.direction ?? 'unset'} scenes=${motion.scenes?.length ?? 0}`);
    for (const [i, scene] of (motion.scenes ?? []).entries()) {
        console.log(`DUMP scene[${i}] id=${scene.sceneId ?? scene.id ?? '?'} durationSec=${scene.durationSec} transitionIn=${JSON.stringify(scene.transitionIn ?? null)} layers=${scene.layers?.length ?? 0}`);
        for (const layer of scene.layers ?? []) {
            const text = clip(layer.text, 400);
            const alt = clip(layer.assetAlt, 200);
            console.log(
                `DUMP   layer id=${layer.id} type=${layer.type} role=${layer.role ?? '-'} delaySec=${layer.delaySec ?? 0} textLen=${text.length} altLen=${alt.length}`
            );
            if (text.length) console.log(`DUMP     text: ${JSON.stringify(text.head)}`);
            if (alt.length) console.log(`DUMP     alt: ${JSON.stringify(alt.head)}`);
            if (layer.assetUrl) console.log(`DUMP     asset: ${layer.assetUrl}`);
        }
    }
}

if (scenes) {
    console.log(`DUMP scenes language=${scenes.language ?? 'unset'} scenes=${scenes.scenes?.length ?? 0}`);
    for (const [i, scene] of (scenes.scenes ?? []).entries()) {
        console.log(
            `DUMP scene[${i}] section=${scene.section ?? '-'} backdrop=${scene.backdrop ? JSON.stringify(clip(scene.backdrop, 120).head) : 'none'} components=${(scene.components ?? []).map((c) => c.kind).join(',')}`
        );
    }
}

console.log(`DUMP segments: ${JSON.stringify(segments.slice(0, 4).map((s) => ({ startSec: s.startSec, endSec: s.endSec, text: clip(s.text, 200).head })))}`);
console.log(`DUMP identity: ${JSON.stringify(ad.identity ?? null)}`);

// The whole record, as a file: a frame can be reproduced from it with the engine alone, so a
// render that looks wrong can be compared against the same composition drawn again.
writeFileSync(
    '/tmp/ad-composition.json',
    JSON.stringify(
        {
            adId: String(ad._id),
            projectId: String(ad.projectId),
            videoStyle: ad.videoStyle ?? null,
            captions: ad.captions ?? null,
            onVideoText: ad.onVideoText ?? null,
            aspectRatio: ad.aspectRatio,
            typeface: ad.typeface ?? null,
            identity: ad.identity ?? null,
            motion,
            scenes,
            segments,
            wordTimings: ad.audioAnalysis?.wordTimings ?? null,
            mp4Url: ad.mp4Url ?? null,
        },
        null,
        2
    )
);
console.log('DUMP wrote /tmp/ad-composition.json');


await disconnectDatabase();
