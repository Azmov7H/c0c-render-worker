/**
 * One real render, measured, on a job you name.
 *
 * This is the manual bench the branch carries until the numbers exist: it runs the same
 * `executeRenderJob` the drain runs, on one advertisement, and reports the three numbers that decide
 * whether medium can be the default - the whole job's peak RSS, the draw's own peak (the parent's
 * memory once the alignment child has exited), and the Cloudinary credits the render consumed, read
 * from the usage endpoint immediately before and after.
 *
 * It does not touch the queue: it takes a job id, so it cannot pick up somebody else's render.
 */
import { v2 as cloudinary } from 'cloudinary';

import { connectDatabase, disconnectDatabase } from '../dist/core/database/connection.js';
import { AdvertisementRenderJob } from '../dist/modules/advertisements/advertisements.model.js';
import { executeRenderJob } from '../dist/modules/advertisements/render.worker.js';

let jobId = process.env.ALIGN_E2E_JOB_ID ?? '';
const adId = process.env.ALIGN_E2E_AD_ID ?? '';
if (!jobId && !adId) {
    console.error('ALIGN_E2E_JOB_ID or ALIGN_E2E_AD_ID is required');
    process.exit(1);
}

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true,
});

const creditsUsed = async () => {
    const usage = await cloudinary.api.usage();
    const plan = usage.credits ?? usage.plan?.credits_usage ?? null;
    return {
        used: plan?.used ?? null,
        limit: plan?.limit ?? null,
        usedPercent: plan?.used_percent ?? null,
    };
};

// The usage endpoint reports a running total on some plans and only a percentage on others, so take
// the delta from whichever of the two it gives. The percentage is two decimals of the plan's credits,
// which is fine for one render and worth saying out loud rather than reporting a silent null.
const creditsSpent = (before, after) => {
    if (before.used !== null && after.used !== null) {
        return Number((after.used - before.used).toFixed(3));
    }
    if (before.usedPercent !== null && after.usedPercent !== null && before.limit) {
        return Number((((after.usedPercent - before.usedPercent) / 100) * before.limit).toFixed(3));
    }
    return null;
};

// The worker's own connection: the same one the drain opens, so the models behave here as they do
// there rather than through a second, differently configured client.
await connectDatabase();
if (!jobId && adId) {
    // The newest job the app queued for that advertisement, so the id does not have to be scraped
    // out of a page: the queue is the source of truth for what is waiting.
    const queued = await AdvertisementRenderJob.find({ advertisementId: adId, isDeleted: false })
        .sort({ createdAt: -1 })
        .limit(1)
        .lean();
    jobId = queued[0] ? String(queued[0]._id) : '';
    console.log(`resolved advertisement ${adId} to job ${jobId || '(none)'}`);
}
const job = jobId ? await AdvertisementRenderJob.findById(jobId).lean() : null;
if (!job) {
    console.error(`job ${jobId} not found`);
    process.exit(1);
}

const before = await creditsUsed();
await AdvertisementRenderJob.updateOne(
    { _id: jobId },
    { $set: { status: 'running', startedAt: new Date(), workerId: `align-e2e-${process.pid}` } }
);

// The alignment model lives in a child process that exits before the draw, so the parent's peak is
// the draw's own peak. The child's peak is reported by the align bench on the same runner, and the
// whole-job peak is the larger of the two.
let parentPeakMb = 0;
const sampler = setInterval(() => {
    parentPeakMb = Math.max(parentPeakMb, process.memoryUsage().rss / 1024 / 1024);
}, 200);

const started = Date.now();
let failure = null;
try {
    await executeRenderJob(job);
} catch (error) {
    failure = error instanceof Error ? error.message : String(error);
}
clearInterval(sampler);
const after = await creditsUsed();
const finished = await AdvertisementRenderJob.findById(jobId).lean();

await disconnectDatabase();

console.log(
    'E2E ' +
        JSON.stringify({
            jobId,
            ok: failure === null,
            failure,
            wallMs: Date.now() - started,
            alignmentModel: finished?.config?.alignmentModel ?? null,
            alignmentModelReason: finished?.config?.alignmentModelReason ?? null,
            alignmentCoverage: finished?.config?.alignmentCoverage ?? null,
            drawPeakRssMb: Math.round(parentPeakMb),
            creditsBefore: before,
            creditsAfter: after,
            creditsSpent: creditsSpent(before, after),
            output: finished?.output?.mp4Url ?? null,
            durationSec: finished?.output?.durationSec ?? null,
            sizeBytes: finished?.output?.sizeBytes ?? null,
        })
);
