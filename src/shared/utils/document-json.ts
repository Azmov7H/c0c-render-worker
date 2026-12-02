import mongoose from 'mongoose';

/**
 * P12 — the `id` alias the client addresses documents by.
 *
 * Mongoose's `id` virtual is a GETTER: it is not part of `toJSON` unless the
 * schema asks for it, so a document serialised as-is carries `_id` and no
 * `id`. The frontend's contract says these documents carry `id` (see
 * `Script`, `Thumbnail` and `AudioSuggestion` in the client types: "Mongoose
 * returns _id mapped to id conventionally with toJSON transform") — and the
 * server never kept that promise.
 *
 * The symptom was silent and total: the script editor asked for
 * `/scripts/undefined`, the thumbnail regeneration and the audio-layer
 * volume/enable controls addressed `undefined` too. The client-side tests
 * never saw it because they mock the API with the `id` already present.
 *
 * One helper, used by every model the client addresses by `id`.
 */
export const withIdAlias = <T extends { _id?: unknown; __v?: number }>(ret: T): T => {
    delete ret.__v;
    const id = ret._id;
    if (typeof id === 'string') {
        (ret as Record<string, unknown>).id = id;
    } else if (id instanceof mongoose.Types.ObjectId) {
        (ret as Record<string, unknown>).id = id.toHexString();
    }
    return ret;
};

/**
 * The same alias for `.lean()` reads.
 *
 * A lean query returns PLAIN objects — the schema's `toJSON` transform never
 * runs — so a lean list is exactly where the `id` went missing. Hydrated
 * documents are covered by the model's transform.
 */
export const withIdAliases = <T extends { _id?: unknown }>(rows: T[]): T[] =>
    rows.map((row) => {
        const id = row._id;
        if (id instanceof mongoose.Types.ObjectId) {
            (row as Record<string, unknown>).id = id.toHexString();
        } else if (typeof id === 'string') {
            (row as Record<string, unknown>).id = id;
        }
        return row;
    });
