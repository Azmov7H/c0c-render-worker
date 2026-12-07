import { MongoMemoryServer } from 'mongodb-memory-server';
import { readFileSync, writeFileSync } from 'fs';
import mongoose from 'mongoose';

const mongo = await MongoMemoryServer.create();
const uri = mongo.getUri('avyra_proof');
process.env.MONGODB_URI = uri;
process.env.NODE_ENV = 'test';
process.env.AD_RENDER_TMP_DIR = '/tmp/proof/tmp';
process.env.CLOUDINARY_CLOUD_NAME = 'proof';
process.env.CLOUDINARY_API_KEY = 'proof';
process.env.CLOUDINARY_API_SECRET = 'proof';

const payload = JSON.parse(readFileSync('/tmp/proof/payload.json', 'utf8'));
const motion = JSON.parse(readFileSync('/tmp/comp.json', 'utf8')).composition;
const rawScenes = JSON.parse(readFileSync('/tmp/mix36_raw.json', 'utf8'));

await mongoose.connect(uri);
const { AdvertisementProject, AdvertisementRenderJob } = await import('/tmp/worker/dist/modules/advertisements/advertisements.model.js');
const { storageService } = await import('/tmp/worker/dist/shared/services/storage.service.js');
const { AudioSuggestion } = await import('/tmp/worker/dist/modules/audio/audio.model.js');
const { runWorkerOnce } = await import('/tmp/worker/dist/modules/advertisements/render.worker.js');
const { compositionHash } = await import('/tmp/worker/dist/modules/advertisements/composition-hash.js');
const { parseMotionProject } = await import('/tmp/worker/dist/modules/advertisements/motion.schema.js');

storageService.uploadVideoBuffer = async (buf) => {
    writeFileSync('/tmp/proof/uploaded.mp4', Buffer.from(buf));
    return { publicId: 'local-sink', secureUrl: 'file:///tmp/proof/uploaded.mp4', bytes: buf.length };
};
storageService.fetchVideoBuffer = async (url) => { const b = readFileSync(String(url).replace('file://', '')); return { buffer: b, bytes: b.length, contentType: 'video/mp4' }; };
storageService.uploadPosterBuffer = async (buf) => {
    writeFileSync('/tmp/proof/poster.jpg', Buffer.from(buf));
    return { publicId: 'local-poster', secureUrl: 'file:///tmp/proof/poster.jpg' };
};
storageService.uploadBuffer = async (buf) => {
    writeFileSync('/tmp/proof/card.png', Buffer.from(buf));
    return { publicId: 'local-card', secureUrl: 'file:///tmp/proof/card.png' };
};
storageService.destroy = async () => {};

const userId = new mongoose.Types.ObjectId();
const projectId = new mongoose.Types.ObjectId();
const ad = await AdvertisementProject.create({
    userId, projectId, motionProject: motion, scenesProject: rawScenes, videoStyle: 'hybrid',
    audioAnalysis: payload.audioAnalysis ?? undefined, voiceover: payload.voiceover ?? undefined,
});
if (payload.audio?.fileUrl) {
    await AudioSuggestion.create({
        userId, projectId, fileUrl: payload.audio.fileUrl, durationSeconds: payload.audio.durationSeconds,
        format: payload.audio.format ?? 'wav', assetType: 'narration', source: payload.audio.source ?? 'generated',
        isDeleted: false,
    });
}
// The hash the pipeline stores is the one the worker recomputes from the document it reads, so it is
// taken from the stored composition rather than from the JSON that was inserted.
const stored = await AdvertisementProject.findById(ad._id).lean();
const parsedStored = parseMotionProject(stored.motionProject);
if (!parsedStored.success) { console.log('stored composition invalid', JSON.stringify(parsedStored.error.issues.slice(0,3))); }
const storedHash = compositionHash(parsedStored.data, 'hybrid');
const job = await AdvertisementRenderJob.create({
    advertisementId: ad._id, projectId, userId, status: 'queued',
    config: {
        resolution: '720p', fps: 30, aspectRatio: '16:9', width: 1280, height: 720,
        compositionHash: storedHash, videoStyle: payload.videoStyle,
        backdrops: payload.backdrops, scenesOverride: payload.scenesOverride,
        captions: true, watermark: false,
    },
});
console.log('queued job', String(job._id));
const ran = await runWorkerOnce();
const after = await AdvertisementRenderJob.findById(job._id).lean();
console.log(JSON.stringify({
    ran,
    status: after.status,
    progress: after.progress,
    output: after.output ?? null,
    error: after.error ?? null,
}, null, 1));
await mongoose.disconnect();
await mongo.stop();
