import 'dotenv/config';

const optional = (value: string | undefined): string | undefined => {
    const trimmed = value?.trim();
    return trimmed ? trimmed : undefined;
};

const mongoUri = optional(process.env.MONGODB_URI);
if (!mongoUri) throw new Error('MONGODB_URI is required');

/** The only settings the render worker reads. */
export const env = {
    NODE_ENV: process.env.NODE_ENV === 'production' ? 'production' : 'development',
    MONGODB_URI: mongoUri,
    CLOUDINARY_CLOUD_NAME: optional(process.env.CLOUDINARY_CLOUD_NAME),
    CLOUDINARY_API_KEY: optional(process.env.CLOUDINARY_API_KEY),
    CLOUDINARY_API_SECRET: optional(process.env.CLOUDINARY_API_SECRET),
} as const;
