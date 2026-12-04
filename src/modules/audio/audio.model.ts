import mongoose, { Schema } from 'mongoose';

export interface ISfxFile {
    fileUrl?: string;
    atSec: number;
    kind: string;
}

export interface IAudioSuggestion {
    projectId: mongoose.Types.ObjectId;
    fileUrl?: string;
    assetType?: string;
    volume?: number;
    enabled?: boolean;
    muted?: boolean;
    isCurrent?: boolean;
    isDeleted?: boolean;
    sfxFiles?: ISfxFile[];
    /**
     * Narration parts, present only when the merged track was past the upload cap and
     * was never uploaded: the renderer joins these, in order, instead.
     */
    narrationSegments?: { index?: number; fileUrl?: string; durationSec?: number }[];
}

/** Read-only view of the shared `audiosuggestions` collection (fields the renderer reads). */
export const AudioSuggestion = mongoose.model<IAudioSuggestion>(
    'AudioSuggestion',
    new Schema<IAudioSuggestion>(
        {
            projectId: Schema.Types.ObjectId,
            fileUrl: String,
            assetType: String,
            volume: Number,
            enabled: Boolean,
            muted: Boolean,
            isCurrent: Boolean,
            isDeleted: Boolean,
            sfxFiles: [{ fileUrl: String, atSec: Number, kind: String }],
        },
        { strict: false, timestamps: true }
    )
);
