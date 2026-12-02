import mongoose, { Schema } from 'mongoose';

/** Read-only view of the shared `projects` collection: only the title is used. */
export const Project = mongoose.model('Project', new Schema({ title: String }, { strict: false }));
