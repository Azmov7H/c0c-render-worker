import { isAllowedAssetUrl } from './advertisements.constants';
import { validateScenesProject, type ScenesProject } from './scenes.schema';

/**
 * The photographs a hybrid video puts behind its story and summary scenes.
 *
 * The plan carries queries, not URLs: the planner never sees or invents an image address. Resolution
 * happens once per render, one search per distinct query, and a query that fails or comes back with
 * something that is not an allowlisted asset is simply dropped. A hybrid video without a backdrop is
 * still a complete video, so nothing here may fail the render.
 */
export interface BackdropPort {
    /** One image URL for a query, or null when the provider has nothing usable. */
    search(query: string): Promise<string | null>;
}

/** The distinct backdrop queries a project asks for, in the order they first appear. */
export const backdropQueries = (project: ScenesProject): string[] => {
    const seen = new Set<string>();
    for (const scene of project.scenes) {
        const query = scene.backdrop?.query?.trim();
        if (query) seen.add(query);
    }
    return [...seen];
};

/** Resolution is bounded: a long video must not turn into a dozen provider calls inside one render. */
export const MAX_BACKDROP_QUERIES = 6;

export const resolveBackdrops = async (
    project: ScenesProject,
    port: BackdropPort,
    limit: number = MAX_BACKDROP_QUERIES
): Promise<Record<string, string>> => {
    const queries = backdropQueries(project).slice(0, limit);
    const resolved = await Promise.all(
        queries.map(async (query) => {
            try {
                const url = await port.search(query);
                if (!url) return null;
                if (!url.startsWith('https://') || !isAllowedAssetUrl(url)) return null;
                return [query, url] as const;
            } catch {
                // A provider that is down, rate limited or unconfigured costs this backdrop, not the video.
                return null;
            }
        })
    );
    return Object.fromEntries(resolved.filter((entry): entry is readonly [string, string] => entry !== null));
};

/**
 * The backdrops a queued job must carry.
 *
 * A hybrid render is drawn by the worker, which has no image provider of its own, so the photographs
 * are resolved here once and travel with the job. Images and animation resolve nothing at all, so a
 * job for either is exactly what it was before this existed.
 */
export const backdropsForJob = async (
    videoStyle: string,
    scenesProject: unknown,
    port: BackdropPort
): Promise<Record<string, string>> => {
    if (videoStyle === 'images') return {};
    const validated = validateScenesProject(scenesProject);
    if (!validated.ok) return {};
    return resolveBackdrops(validated.project, port);
};
