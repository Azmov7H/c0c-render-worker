/**
 * One real render, measured, on a job the bench owns.
 *
 * It runs the same `executeRenderJob` the drain runs, on one advertisement, and reports the three
 * numbers that decide whether medium can be the default - the whole job's peak RSS, the draw's own
 * peak (the parent's memory once the alignment child has exited), and the Cloudinary credits the
 * render consumed, read from the usage endpoint immediately before and after.
 *
 * The job row is the bench's own, not the app's queue. Taking the newest queued job for an
 * advertisement raced the production drain: the drain claims a queued job within seconds and
 * whatever it touches changes the advertisement's composition hash, so the job is stale by the time
 * this process picks it up, and the worker's own guard refuses it (correctly). So the bench creates
 * a row that the drain will never claim - status running, a worker id of its own - from the
 * advertisement's composition as it stands now, and deletes it when the measurement is done.
 *
 * What that costs: this proves executeRenderJob, not the queue-to-drain path. The drain is unchanged
 * and renders daily; nothing here is evidence that queueing works.
 */
import { v2 as cloudinary } from 'cloudinary';

import { connectDatabase, disconnectDatabase } from '../dist/core/database/connection.js';
import {
    AdvertisementProject,
    AdvertisementRenderJob,
} from '../dist/modules/advertisements/advertisements.model.js';
import { compositionHash } from '../dist/modules/advertisements/composition-hash.js';
import { DEFAULT_AD_VIDEO_STYLE } from '../dist/modules/advertisements/advertisements.constants.js';
import { executeRenderJob } from '../dist/modules/advertisements/render.worker.js';

const adId = process.env.ALIGN_E2E_AD_ID ?? '';
const existingJobId = process.env.ALIGN_E2E_JOB_ID ?? '';
const branchSha = (process.env.GITHUB_SHA ?? 'local').slice(0, 7);
if (!existingJobId && !adId) {
    console.error('ALIGN_E2E_AD_ID or ALIGN_E2E_JOB_ID is required');
    process.exit(1);
}

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true,
});

// The usage endpoint reports a running total on some plans and only a percentage on others, so take
// the delta from whichever of the two it gives. The percentage is two decimals of the plan's credits,
// which is fine for one render and worth saying out loud rather than reporting a silent null.
const creditsUsed = async () => {
    const usage = await cloudinary.api.usage();
    const plan = usage.credits ?? usage.plan?.credits_usage ?? null;
    return {
        used: plan?.used ?? null,
        limit: plan?.limit ?? null,
        usedPercent: plan?.used_percent ?? null,
    };
};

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

let benchJobId = null;
let job = null;
if (existingJobId) {
    // The manual path: measure a job the app queued, by id.
    job = await AdvertisementRenderJob.findById(existingJobId).lean();
} else {
    const ad = await AdvertisementProject.findById(adId).lean();
    if (!ad) {
        console.error(`advertisement ${adId} not found`);
        process.exit(1);
    }
    // The composition as it stands now, and the config the app last queued for it, so the bench
    // draws the same advertisement the app would rather than one it invented.
    const template = await AdvertisementRenderJob.find({ advertisementId: adId, isDeleted: false })
        .sort({ createdAt: -1 })
        .limit(1)
        .lean();
    const videoStyle = template[0]?.config?.videoStyle ?? DEFAULT_AD_VIDEO_STYLE;
    // Everything the app queued for this advertisement except the pieces that describe a different
    // job: a chunk slice belongs to the group it came from, and the hash is recomputed below.
    const config = {
        ...(template[0]?.config ?? {}),
        videoStyle,
        compositionHash: compositionHash(ad.motionProject, videoStyle),
    };
    delete config.chunk;
    const created = await AdvertisementRenderJob.create({
        advertisementId: ad._id,
        projectId: ad.projectId,
        userId: ad.userId,
        status: 'running',
        workerId: `align-e2e-${branchSha}-${process.pid}`,
        startedAt: new Date(),
        config,
        attempt: 0,
        maxAttempts: 1,
        progress: { percent: 0, stage: 'running', frame: 0, totalFrames: 0 },
        cancelRequested: false,
        quotaReserved: false,
        creditsReserved: 0,
        // Findable by someone who has never read this thread: the prefix says what made it, and the
        // advertisement and branch are in the key.
        idempotencyKey: `align-e2e-${branchSha}-${String(ad._id)}-${Date.now()}`,
    });
    benchJobId = String(created._id);
    job = created.toObject();
    console.log(`bench job ${benchJobId} for advertisement ${adId} at ${branchSha}`);
}

if (!job) {
    console.error(`job ${existingJobId} not found`);
    process.exit(1);
}

const before = await creditsUsed();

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
const finished = await AdvertisementRenderJob.findById(job._id).lean();

// The row was written into production data, so it does not outlive the measurement: deleted when the
// delete works, marked cancelled when it does not, and the log says which happened.
let cleanup = 'not-a-bench-job';
if (benchJobId) {
    const removed = await AdvertisementRenderJob.deleteOne({ _id: benchJobId });
    if (removed.deletedCount === 1) {
        cleanup = `deleted job ${benchJobId}`;
    } else {
        await AdvertisementRenderJob.updateOne(
            { _id: benchJobId },
            { $set: { status: 'cancelled', cancelledAt: new Date() } }
        );
        cleanup = `marked job ${benchJobId} cancelled`;
    }
}

await disconnectDatabase();

console.log(`E2E cleanup: ${cleanup}`);
console.log(
    'E2E ' +
        JSON.stringify({
            jobId: String(job._id),
            benchJob: Boolean(benchJobId),
            branchSha,
            proves: 'executeRenderJob only; the queue-to-drain path is not exercised here',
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
