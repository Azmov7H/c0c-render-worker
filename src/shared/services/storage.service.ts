// M2-T26 — Cloudinary storage seam. Server-side only; the frontend never
// sees credentials (signed uploads or backend-mediated only).
import { v2 as cloudinary } from 'cloudinary';
import type { UploadApiResponse } from 'cloudinary';
import { env } from '../../core/config/env';
import { ServiceUnavailableError } from '../../core/errors';
import { logger } from '../utils/logger';
import { summariseUpstreamError } from '../utils/redact';

export interface CloudinaryMetadata {
    publicId: string;
    secureUrl: string;
    resourceType: string;
    format?: string;
    width?: number;
    height?: number;
    fileSize?: number;
    uploadedAt: Date;
}

/** A5 — bounded evidence from the verification fetch, not just its bytes. */
export interface FetchedVideoBuffer {
    buffer: Buffer;
    bytes: number;
    /** The URL after redirects; it must still resolve to an allowlisted host. */
    finalUrl: string;
    etag?: string;
    contentType?: string;
}

export type StorageStatus = 'stored' | 'pending' | 'legacy' | 'failed';

/** A5 — only Cloudinary delivery hosts may be fetched back for verification. */
export const CLOUDINARY_ASSET_HOSTS = ['res.cloudinary.com', 'video.cloudinary.com'] as const;

export function isCloudinaryAssetUrl(value: string): boolean {
    try {
        const parsed = new URL(value);
        if (parsed.protocol !== 'https:') return false;
        return CLOUDINARY_ASSET_HOSTS.some(
            (host) => parsed.hostname === host || parsed.hostname.endsWith(`.${host}`)
        );
    } catch {
        return false;
    }
}

export function storageConfigured(): boolean {
    return Boolean(env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET);
}

function client() {
    if (!storageConfigured()) {
        throw new ServiceUnavailableError('STORAGE_NOT_CONFIGURED: image storage is not configured.');
    }
    cloudinary.config({
        cloud_name: env.CLOUDINARY_CLOUD_NAME,
        api_key: env.CLOUDINARY_API_KEY,
        api_secret: env.CLOUDINARY_API_SECRET,
        secure: true,
    });
    return cloudinary;
}

export const storageService = {
    uploadBuffer: async (
        buffer: Buffer,
        opts: {
            projectId: string;
            category: 'thumbnail' | 'gallery' | 'advertisement' | 'render' | 'voiceover' | 'poster' | 'soundmail' | 'sfx' | 'music';
            resourceType?: 'image' | 'video' | 'audio';
            publicId?: string;
            timeoutMs?: number;
            /** Explicit MIME for audio bytes (Cloudinary accepts WAV/MP3). */
            mime?: string;
        },
    ): Promise<CloudinaryMetadata> => {
        const c = client();
        const resourceType = opts.resourceType ?? 'image';
        try {
            const mime =
                resourceType === 'video'
                    ? 'video/mp4'
                    : resourceType === 'audio'
                      ? (opts.mime ?? 'audio/mpeg')
                      : // Cloudinary rejects wildcard data-URI MIMEs; it sniffs
                        // the real image format from the bytes instead.
                        'application/octet-stream';
            const options = {
                folder: `c0c/${opts.projectId}/${opts.category}`,
                // Cloudinary treats audio as a video resource; the API's
                // `resource_type` union has no `audio` member.
                resource_type: (resourceType === 'audio' ? 'video' : resourceType) as
                    | 'image'
                    | 'video',
                ...(opts.publicId ? { public_id: opts.publicId } : {}),
                timeout: opts.timeoutMs ?? 120_000,
            };
            /**
             * A finished render goes up as raw bytes, not as a base64 data URI.
             * Inline base64 adds a third to the request body, and the merged
             * MP4 of a chunked render is the largest thing this service ever
             * sends — that inflation is what a merge job's upload died on.
             */
            const result =
                resourceType === 'video'
                    ? await new Promise<UploadApiResponse>((resolve, reject) => {
                          const stream = c.uploader.upload_stream(options, (error, uploaded) =>
                              error ? reject(error) : resolve(uploaded as UploadApiResponse)
                          );
                          stream.end(buffer);
                      })
                    : await c.uploader.upload(`data:${mime};base64,${buffer.toString('base64')}`, options);
            return {
                publicId: result.public_id,
                secureUrl: result.secure_url,
                resourceType: result.resource_type,
                format: result.format,
                width: result.width,
                height: result.height,
                fileSize: result.bytes,
                uploadedAt: new Date(),
            };
        } catch (error) {
            // The size belongs in the log: an upload that fails only when the
            // file is large reads as a random provider error without it.
            logger.warn(
                `storage upload failed (${resourceType}, ${buffer.length} bytes): ${summariseUpstreamError(error)}`
            );
            throw new ServiceUnavailableError('Provider storage upload failed.');
        }
    },

    /** A5: the worker's MP4. Kept separate so resource_type cannot drift. */
    uploadVideoBuffer: async (
        buffer: Buffer,
        opts: { advertisementId: string; jobId: string; timeoutMs?: number },
    ): Promise<CloudinaryMetadata> =>
        storageService.uploadBuffer(buffer, {
            projectId: opts.advertisementId,
            category: 'render',
            resourceType: 'video',
            publicId: `ad-${opts.jobId}`,
            timeoutMs: opts.timeoutMs,
        }),

    /**
     * A5 — re-fetch the uploaded MP4 so completion proves the Cloudinary URL
     * serves the same bytes that were produced locally. Host, protocol,
     * timeout and size are bounded: this is a server-side verification fetch,
     * not a generic proxy.
     */
    fetchVideoBuffer: async (
        url: string,
        opts: { timeoutMs?: number; maxBytes?: number } = {}
    ): Promise<FetchedVideoBuffer> => {
        if (!isCloudinaryAssetUrl(url)) {
            throw new ServiceUnavailableError(
                'Render verification URL is not an allowlisted Cloudinary host.',
                'RENDER_VERIFICATION_URL_INVALID'
            );
        }
        const timeoutMs = opts.timeoutMs ?? 60_000;
        const maxBytes = opts.maxBytes ?? 200 * 1024 * 1024;
        try {
            const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
            }
            // A redirect to another host must not be fetched or trusted as
            // Cloudinary-delivered evidence.
            const finalUrl = response.url || url;
            if (!isCloudinaryAssetUrl(finalUrl)) {
                throw new Error('verification redirect left the Cloudinary allowlist');
            }
            const contentLength = Number(response.headers.get('content-length') ?? 0);
            if (Number.isFinite(contentLength) && contentLength > maxBytes) {
                throw new Error('over verification size cap');
            }
            const buffer = Buffer.from(await response.arrayBuffer());
            if (buffer.length > maxBytes) {
                throw new Error('over verification size cap');
            }
            return {
                buffer,
                bytes: buffer.length,
                finalUrl,
                etag: response.headers.get('etag') ?? undefined,
                contentType: response.headers.get('content-type') ?? undefined,
            };
        } catch (error) {
            logger.warn('storage verification fetch failed', summariseUpstreamError(error));
            throw new ServiceUnavailableError(
                'The uploaded render could not be verified from Cloudinary.',
                'RENDER_VERIFICATION_FETCH_FAILED'
            );
        }
    },

    uploadPosterBuffer: async (
        buffer: Buffer,
        opts: { advertisementId: string; jobId: string },
    ): Promise<CloudinaryMetadata> =>
        storageService.uploadBuffer(buffer, {
            projectId: opts.advertisementId,
            category: 'poster',
            resourceType: 'image',
            publicId: `ad-${opts.jobId}-poster`,
        }),

    /** P06 / A6-M: real audio bytes (WAV or MP3) ingested from a provider or user file. */
    uploadAudioBuffer: async (
        buffer: Buffer,
        opts: {
            projectId: string;
            category: 'voiceover' | 'soundmail' | 'sfx' | 'music';
            publicId?: string;
            mime?: string;
            timeoutMs?: number;
        },
    ): Promise<CloudinaryMetadata> =>
        storageService.uploadBuffer(buffer, {
            projectId: opts.projectId,
            category: opts.category,
            resourceType: 'audio',
            publicId: opts.publicId,
            mime: opts.mime,
            timeoutMs: opts.timeoutMs,
        }),

    uploadFromUrl: async (
        url: string,
        opts: { projectId: string; category: 'thumbnail' | 'gallery'; timeoutMs?: number; maxBytes?: number },
    ): Promise<CloudinaryMetadata> => {
        const timeoutMs = opts.timeoutMs ?? 20_000;
        const maxBytes = opts.maxBytes ?? 25 * 1024 * 1024;
        let buf: Buffer;
        try {
            const parsed = new URL(url);
            if (parsed.protocol !== 'https:') throw new Error('provider URL must be https');
            const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            buf = Buffer.from(await res.arrayBuffer());
            if (buf.length > maxBytes) throw new Error('over ingest cap');
        } catch (error) {
            logger.warn('storage ingest fetch failed', summariseUpstreamError(error));
            throw new ServiceUnavailableError('Provider fetch failed during ingestion.');
        }
        return storageService.uploadBuffer(buf, { projectId: opts.projectId, category: opts.category });
    },

    destroy: async (publicId: string, resourceType: 'image' | 'video' | 'audio' = 'image'): Promise<void> => {
        if (!storageConfigured()) return;
        client();
        try {
            await cloudinary.uploader.destroy(publicId, {
                resource_type: resourceType,
                // Without CDN invalidation a deleted render stays downloadable
                // from the edge cache, which breaks retention/cleanup.
                invalidate: true,
            });
        } catch (error) {
            logger.warn('storage destroy failed (best-effort)', summariseUpstreamError(error));
        }
    },

    /** A6-M: browser uploads real audio bytes directly; credentials stay server-side. */
    signAudioUpload: (opts: {
        projectId: string;
        category: 'voiceover' | 'soundmail' | 'sfx' | 'music';
        publicId?: string;
    }): {
        cloudName: string;
        apiKey: string;
        timestamp: number;
        signature: string;
        folder: string;
        publicId?: string;
        resourceType: 'video';
    } => {
        const c = client();
        const apiSecret = env.CLOUDINARY_API_SECRET;
        const apiKey = env.CLOUDINARY_API_KEY;
        if (!apiSecret || !apiKey) {
            throw new ServiceUnavailableError('STORAGE_NOT_CONFIGURED: audio storage is not configured.');
        }
        const timestamp = Math.round(Date.now() / 1000);
        const folder = `c0c/${opts.projectId}/${opts.category}`;
        const params: Record<string, string> = {
            folder,
            timestamp: String(timestamp),
            resource_type: 'video',
            ...(opts.publicId ? { public_id: opts.publicId } : {}),
        };
        return {
            cloudName: String(env.CLOUDINARY_CLOUD_NAME),
            apiKey,
            timestamp,
            signature: c.utils.api_sign_request(params, apiSecret),
            folder,
            publicId: opts.publicId,
            resourceType: 'video',
        };
    },

    signUpload: (params: Record<string, string>): { signature: string; timestamp: number } => {
        const c = client();
        const apiSecret = env.CLOUDINARY_API_SECRET;
        if (!apiSecret) {
            throw new ServiceUnavailableError('STORAGE_NOT_CONFIGURED: image storage is not configured.');
        }
        const timestamp = Math.round(Date.now() / 1000);
        const signature = c.utils.api_sign_request(params, apiSecret);
        return { signature, timestamp };
    },
};
