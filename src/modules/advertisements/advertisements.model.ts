import type { Document } from 'mongoose';
import mongoose, { Schema } from 'mongoose';

import {
    AD_ASPECT_RATIOS,
    AD_DIRECTIONS,
    AD_LANGUAGES,
    AD_STATUSES,
    AD_TYPOGRAPHY_PROFILES,
    AD_VIDEO_STYLES,
    RENDER_JOB_STATUSES,
    RENDER_MAX_ATTEMPTS,
    VOICE_SOURCES,
} from './advertisements.constants';
import { withIdAlias } from '../../shared/utils/document-json';


export interface IAdvertisementProject extends Document {
    userId: mongoose.Types.ObjectId;
    projectId: mongoose.Types.ObjectId;
    contentLanguage: (typeof AD_LANGUAGES)[number];
    languageSource: 'content-detected' | 'user-confirmed';
    languageConfidence: number;
    languageConfirmed: boolean;
    direction: (typeof AD_DIRECTIONS)[number];
    typographyProfile: (typeof AD_TYPOGRAPHY_PROFILES)[number];
    voiceLanguage?: string;
    voiceSource: (typeof VOICE_SOURCES)[number];
    audioAssetId?: mongoose.Types.ObjectId;
    /** Capability-driven voiceover run, including per-segment retry evidence. */
    voiceover?: Record<string, unknown>;
    audioAnalysis?: Record<string, unknown>;
    motionProject?: Record<string, unknown>;
    motionVersion: number;
    compositionHash?: string;
    motionGeneratedBy?: 'ai' | 'fallback';
    motionFallbackReason?: string;
    aspectRatio: (typeof AD_ASPECT_RATIOS)[number];
    status: (typeof AD_STATUSES)[number];
    renderStale: boolean;
    latestRenderJobId?: mongoose.Types.ObjectId;
    posterUrl?: string;
    mp4Url?: string;
    /** Which builder drew the last finished render, and why it was not the style asked for. */
    drawnWith?: 'motion' | 'scenes';
    drawFallbackReason?: string;
    lastRenderedAt?: Date;
    isDeleted: boolean;
    createdAt: Date;
    updatedAt: Date;
}

const advertisementProjectSchema = new Schema<IAdvertisementProject>(
    {
        userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
        projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
        contentLanguage: { type: String, enum: AD_LANGUAGES, default: 'en' },
        languageSource: {
            type: String,
            enum: ['content-detected', 'user-confirmed'],
            default: 'content-detected',
        },
        languageConfidence: { type: Number, min: 0, max: 1, default: 0 },
        languageConfirmed: { type: Boolean, default: false },
        direction: { type: String, enum: AD_DIRECTIONS, default: 'ltr' },
        typographyProfile: {
            type: String,
            enum: AD_TYPOGRAPHY_PROFILES,
            default: 'latin',
        },
        voiceLanguage: { type: String, trim: true },
        voiceSource: { type: String, enum: VOICE_SOURCES, default: 'none' },
        audioAssetId: { type: Schema.Types.ObjectId, ref: 'AudioSuggestion' },
        // Written only through voiceoverService, which validates locale/voice
        // against the provider capability probe and enforces script-version binding.
        voiceover: { type: Schema.Types.Mixed, default: undefined },
        // Bounded, validated by `audioAnalysisSchema` / `motionProjectSchema`
        // at every write. Mixed keeps the composition free of Mongoose's
        // duplicate schema vocabulary while the service remains the gate.
        audioAnalysis: { type: Schema.Types.Mixed },
        motionProject: { type: Schema.Types.Mixed },
        motionVersion: { type: Number, min: 0, default: 0 },
        compositionHash: { type: String, trim: true },
        motionGeneratedBy: { type: String, enum: ['ai', 'fallback'] },
        motionFallbackReason: { type: String, maxlength: 500 },
        aspectRatio: { type: String, enum: AD_ASPECT_RATIOS, default: '16:9' },
        status: { type: String, enum: AD_STATUSES, default: 'draft', index: true },
        renderStale: { type: Boolean, default: true },
        latestRenderJobId: { type: Schema.Types.ObjectId, ref: 'AdvertisementRenderJob' },
        posterUrl: { type: String, trim: true },
        mp4Url: { type: String, trim: true },
        drawnWith: { type: String, enum: ['motion', 'scenes'] },
        drawFallbackReason: { type: String, maxlength: 500 },
        lastRenderedAt: { type: Date },
        isDeleted: { type: Boolean, default: false, index: true },
    },
    {
        timestamps: true,
        toJSON: {
            transform: (_doc, ret: Record<string, unknown>) => withIdAlias(ret),
        },
    }
);

advertisementProjectSchema.index(
    { projectId: 1 },
    { unique: true, partialFilterExpression: { isDeleted: false } }
);
advertisementProjectSchema.index({ userId: 1, isDeleted: 1, updatedAt: -1 });
advertisementProjectSchema.index({ userId: 1, status: 1 });
advertisementProjectSchema.index({ projectId: 1, isDeleted: 1 });

export const AdvertisementProject = mongoose.model<IAdvertisementProject>(
    'AdvertisementProject',
    advertisementProjectSchema
);

export interface RenderFrameSample {
    timeSec: number;
    sha256: string;
}

export interface RenderOutputVerification {
    verifiedAt: Date;
    source: 'cloudinary';
    codec: string;
    pixFmt: string;
    width: number;
    height: number;
    fps: number;
    durationSec: number;
    frameCount: number;
    audioStreams: number;
    audioStartDriftSec?: number;
    audioDurationDriftSec?: number;
    blackDetectSeconds?: number;
    sampledScenes?: number;
    /** Durable render evidence: both byte hashes must match. */
    localSha256: string;
    remoteSha256: string;
    /** Fetch metadata retained from the Cloudinary verification request. */
    finalUrl: string;
    etag?: string;
    contentType?: string;
    frameSamples: RenderFrameSample[];
    remoteBytes: number;
}

export interface IAdvertisementRenderJob extends Document {
    advertisementId: mongoose.Types.ObjectId;
    projectId: mongoose.Types.ObjectId;
    userId: mongoose.Types.ObjectId;
    status: (typeof RENDER_JOB_STATUSES)[number];
    /**
     * What this job asks the worker for. `render` draws a film; `gate` scores the photographs the app
     * already resolved and answers with a verdict per query, drawing nothing. Absent means `render`,
     * which is every job queued before this field existed.
     */
    kind?: 'render' | 'gate';
    /** A gate job's answer, one per query, with the gate's own line explaining it. */
    photoVerdicts?: Array<{ query: string; url?: string; verdict: 'kept' | 'dropped' | 'skipped'; note?: string }>;
    config: {
        resolution: '720p' | '1080p';
        fps: 30;
        aspectRatio: '16:9' | '9:16' | '1:1';
        width: number;
        height: number;
        compositionHash: string;
        /** The scenes engine version this job was queued with; a worker on a different one refuses it. */
        scenesVersion?: string;
        /**
         * The motion engine version this job was queued with; a worker on a different one refuses it.
         * Named for the engine, not `motionVersion`: the advertisement has its own motionVersion
         * counter, and two fields with one name is how the wrong one gets read.
         */
        motionEngineVersion?: string;
        /**
         * How the video is drawn, written by the app when it queues the job. Absent on jobs queued
         * before the field existed: those were all images, so every reader defaults to it.
         */
        videoStyle?: (typeof AD_VIDEO_STYLES)[number];
        /**
         * A hybrid job's photographs, keyed by the query the plan asked for. Resolved by the app when
         * the job is queued, because this worker has no image provider of its own.
         */
        backdrops?: Record<string, string>;
        /** The scenes plan the app completed for this job, when it had to. */
        scenesOverride?: Record<string, unknown>;
        /**
         * Scenes the no-on-video-text rule emptied on purpose, named by the app that prepared the
         * plan. They draw as ground plus caption; a scene that is empty for any other reason is still
         * refused.
         */
        captionOnlyScenes?: string[];
        /** The project's own visual identity, chosen or derived by the app. */
        identity?: Record<string, unknown>;
        watermark: boolean;
        /** Burn captions into the render. Absent on jobs queued before this field existed: treated as true. */
        captions?: boolean;
        /**
         * Height of the reserved strip the caption is drawn in, under the picture.
         *
         * The app decides the number, because it knows the frame the ad is drawn at and the setting
         * the person chose. Absent means the caption is drawn over the picture, which is what every
         * job queued before this field existed did.
         */
        captionBandPx?: number;
        /**
         * Present when this job is one piece of a chunked long-video render. Chunk jobs render
         * silently with no branded intro except the first; the merge job (merge: true) joins the
         * finished chunks and is the one that completes the advertisement.
         */
        chunk?: {
            index: number;
            count: number;
            groupId: string;
            merge?: boolean;
        };
    };
    /** Chunk jobs carry their own slice of the composition; validated with parseMotionProject. */
    motionOverride?: unknown;
    attempt: number;
    maxAttempts: number;
    workerId?: string;
    heartbeatAt?: Date;
    startedAt?: Date;
    completedAt?: Date;
    failedAt?: Date;
    cancelledAt?: Date;
    progress: {
        percent: number;
        stage: string;
        frame: number;
        totalFrames: number;
    };
    output?: {
        mp4Url: string;
        posterUrl?: string;
        publicId?: string;
        posterPublicId?: string;
        thumbnailCardUrl?: string;
        /** Which builder drew this file: the composition, or the explainer engine. */
        drawnWith?: 'motion' | 'scenes';
        /** Why the requested style could not draw it, when the two differ. */
        drawFallbackReason?: string;
        /** One line per photograph the film considered, with its score and the verdict. */
        photoGate?: string[];
        sizeBytes?: number;
        durationSec?: number;
        width?: number;
        height?: number;
        fps?: number;
        verification: RenderOutputVerification;
    };
    error?: {
        code: string;
        message: string;
        retryable: boolean;
    };
    cancelRequested: boolean;
    quotaReserved: boolean;
    /**
     * Estimated render CPU this job holds from the month's shared pool, in seconds.
     * Set when the reservation is taken and zeroed once it is given back, so the row
     * itself is the latch. Zero means nothing is held.
     */
    cpuReservedSeconds?: number;
    cpuReservedMonth?: string;
    creditsReserved: number;
    idempotencyKey?: string;
    isDeleted: boolean;
    createdAt: Date;
    updatedAt: Date;
}

const renderJobSchema = new Schema<IAdvertisementRenderJob>(
    {
        advertisementId: {
            type: Schema.Types.ObjectId,
            ref: 'AdvertisementProject',
            required: true,
            index: true,
        },
        projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
        userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
        status: { type: String, enum: RENDER_JOB_STATUSES, default: 'queued', index: true },
        kind: { type: String, enum: ['render', 'gate'], default: 'render' },
        photoVerdicts: { type: Schema.Types.Mixed },
        config: {
            resolution: { type: String, enum: ['720p', '1080p'], required: true },
            fps: { type: Number, enum: [30], required: true },
            aspectRatio: { type: String, enum: AD_ASPECT_RATIOS, required: true },
            width: { type: Number, required: true, min: 1 },
            height: { type: Number, required: true, min: 1 },
            compositionHash: { type: String, required: true },
            scenesVersion: { type: String, trim: true },
            motionEngineVersion: { type: String, trim: true },
            videoStyle: { type: String, enum: AD_VIDEO_STYLES, default: 'images' },
            backdrops: { type: Schema.Types.Mixed },
            scenesOverride: { type: Schema.Types.Mixed },
            captionOnlyScenes: { type: [String], default: undefined },
            identity: { type: Schema.Types.Mixed },
            watermark: { type: Boolean, default: false },
            captions: { type: Boolean, default: true },
            chunk: {
                index: { type: Number, min: 0 },
                count: { type: Number, min: 1 },
                groupId: { type: String, trim: true },
                merge: { type: Boolean },
            },
        },
        motionOverride: { type: Schema.Types.Mixed },
        attempt: { type: Number, default: 0, min: 0 },
        maxAttempts: { type: Number, default: RENDER_MAX_ATTEMPTS, min: 1 },
        workerId: { type: String, trim: true },
        heartbeatAt: { type: Date },
        startedAt: { type: Date },
        completedAt: { type: Date },
        failedAt: { type: Date },
        cancelledAt: { type: Date },
        progress: {
            percent: { type: Number, default: 0, min: 0, max: 100 },
            stage: { type: String, default: 'queued' },
            frame: { type: Number, default: 0, min: 0 },
            totalFrames: { type: Number, default: 0, min: 0 },
        },
        output: {
            mp4Url: { type: String, trim: true },
            posterUrl: { type: String, trim: true },
            publicId: { type: String, trim: true },
            posterPublicId: { type: String, trim: true },
            thumbnailCardUrl: { type: String, trim: true },
            drawnWith: { type: String, enum: ['motion', 'scenes'] },
            drawFallbackReason: { type: String, maxlength: 500 },
            // The photograph gate's lines. The interface alone is not enough: Mongoose drops any path
            // the schema does not name, which is how a value that was set arrived as an empty array.
            photoGate: { type: [String] },
            sizeBytes: { type: Number, min: 0 },
            durationSec: { type: Number, min: 0 },
            width: { type: Number, min: 1 },
            height: { type: Number, min: 1 },
            fps: { type: Number, min: 1 },
            // Required fields are enforced by `renderService.complete()`, not
            // Mongoose update validators: nested `required` paths reject any
            // `$set` on `output.*` for a job created without an output object.
            verification: {
                verifiedAt: { type: Date },
                source: { type: String, enum: ['cloudinary'] },
                codec: { type: String },
                pixFmt: { type: String },
                width: { type: Number, min: 1 },
                height: { type: Number, min: 1 },
                fps: { type: Number, min: 1 },
                durationSec: { type: Number, min: 0 },
                frameCount: { type: Number, min: 1 },
                audioStreams: { type: Number, min: 0 },
                audioStartDriftSec: { type: Number, min: 0 },
                audioDurationDriftSec: { type: Number, min: 0 },
                blackDetectSeconds: { type: Number, min: 0 },
                sampledScenes: { type: Number, min: 0 },
                localSha256: { type: String },
                remoteSha256: { type: String },
                finalUrl: { type: String },
                etag: { type: String },
                contentType: { type: String },
                frameSamples: {
                    type: [
                        {
                            timeSec: { type: Number, min: 0 },
                            sha256: { type: String },
                        },
                    ],
                    _id: false,
                },
                remoteBytes: { type: Number, min: 1 },
            },
        },
        error: {
            code: { type: String, trim: true },
            message: { type: String, trim: true, maxlength: 500 },
            retryable: { type: Boolean, default: false },
        },
        cancelRequested: { type: Boolean, default: false },
        quotaReserved: { type: Boolean, default: true },
        cpuReservedSeconds: { type: Number, default: 0, min: 0 },
        cpuReservedMonth: { type: String, trim: true },
        creditsReserved: { type: Number, default: 0, min: 0 },
        idempotencyKey: { type: String, trim: true },
        isDeleted: { type: Boolean, default: false },
    },
    {
        timestamps: true,
        toJSON: {
            transform: (_doc, ret: Record<string, unknown>) => withIdAlias(ret),
        },
    }
);

renderJobSchema.index({ status: 1, createdAt: 1 });
renderJobSchema.index({ advertisementId: 1, createdAt: -1 });
renderJobSchema.index({ status: 1, heartbeatAt: 1 });
// A sparse compound index would still index jobs that have no idempotency key
// (because `userId` exists), making a second concurrent render collide on
// `idempotencyKey: null`. Partial filtering limits uniqueness to real keys.
renderJobSchema.index(
    { userId: 1, idempotencyKey: 1 },
    { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);

export const AdvertisementRenderJob = mongoose.model<IAdvertisementRenderJob>(
    'AdvertisementRenderJob',
    renderJobSchema
);
