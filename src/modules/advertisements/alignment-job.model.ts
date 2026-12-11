/**
 * The alignment job an advertisement's narration goes through before its plan is drawn.
 *
 * It is a collection of its own rather than a render job kind: it is created when the analysis is
 * written, long before anyone asks for a render, and the render request waits on it. A job carries
 * the asset it belongs to, so a second analysis of the same recording does not measure it twice and a
 * new recording does not inherit the last one's measurement.
 */
import mongoose, { Schema, type Document, type Types } from 'mongoose';

export const ALIGNMENT_JOB_STATUSES = ['queued', 'running', 'done', 'failed'] as const;
export type AlignmentJobStatus = (typeof ALIGNMENT_JOB_STATUSES)[number];

export interface IAdvertisementAlignmentJob extends Document {
    advertisementId: Types.ObjectId;
    projectId: Types.ObjectId;
    audioAssetId: Types.ObjectId;
    status: AlignmentJobStatus;
    /** The ad's language, so the right calibration is applied and named. */
    language?: string;
    /** The aligner model asked for. Named `alignModel`: `model` is a Document method. */
    alignModel: string;
    budgetMs: number;
    attempts: number;
    /** Windows decoded so far, as the child reported them: the panel's bar reads this. */
    progress?: { done: number; windows: number; elapsedMs: number };
    /** A named failure, never a message a person has to interpret. */
    failure?: { code: string; message: string };
    coverage?: number;
    calibrationMs?: number;
    calibrationId?: string;
    claimedBy?: string;
    claimedAt?: Date;
    startedAt?: Date;
    finishedAt?: Date;
    createdAt: Date;
    updatedAt: Date;
}

const alignmentJobSchema = new Schema<IAdvertisementAlignmentJob>(
    {
        advertisementId: { type: Schema.Types.ObjectId, ref: 'AdvertisementProject', required: true, index: true },
        projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
        audioAssetId: { type: Schema.Types.ObjectId, required: true },
        status: { type: String, enum: ALIGNMENT_JOB_STATUSES, default: 'queued', index: true },
        language: { type: String, trim: true },
        alignModel: { type: String, default: 'medium' },
        budgetMs: { type: Number, required: true },
        attempts: { type: Number, default: 0, min: 0 },
        progress: { type: Schema.Types.Mixed },
        failure: { type: Schema.Types.Mixed },
        coverage: { type: Number, min: 0, max: 1 },
        calibrationMs: { type: Number },
        calibrationId: { type: String, trim: true },
        claimedBy: { type: String, trim: true },
        claimedAt: { type: Date },
        startedAt: { type: Date },
        finishedAt: { type: Date },
    },
    { timestamps: true }
);

alignmentJobSchema.index({ advertisementId: 1, audioAssetId: 1, status: 1 });
alignmentJobSchema.index({ status: 1, createdAt: 1 });

export const AdvertisementAlignmentJob =
    (mongoose.models.AdvertisementAlignmentJob as mongoose.Model<IAdvertisementAlignmentJob>) ??
    mongoose.model<IAdvertisementAlignmentJob>('AdvertisementAlignmentJob', alignmentJobSchema);
