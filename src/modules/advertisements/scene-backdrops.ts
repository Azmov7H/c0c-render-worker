import { logger } from '../../shared/utils/logger';
import { isAllowedAssetUrl } from './advertisements.constants';
import { validateScenesProject, type Scene, type ScenesProject } from './scenes.schema';

/**
 * The photographs a hybrid video puts behind its story and summary scenes.
 *
 * The plan carries queries, not URLs: the planner never sees or invents an image address. Resolution
 * happens once per render, one search per distinct query, and a query that fails or comes back with
 * something that is not an allowlisted asset is simply dropped. A hybrid video without a backdrop is
 * still a complete video, so nothing here may fail the render.
 */
/** What the provider hands back for one query: the address, and what it says the picture shows. */
export interface BackdropHit {
    url: string;
    /** The provider's own description of the picture. Empty when it sends none. */
    alt?: string;
    /** The provider's tags for the picture. Empty when it sends none. */
    tags?: string[];
    /** The creator the provider reported, for the source line drawn under the photograph. */
    credit?: string;
}

export interface BackdropPort {
    /**
     * One image URL for a query, or null when the provider has nothing usable.
     *
     * `exclude` lists the photographs already used by earlier queries in the same pass. A provider
     * answers near-identical queries with the same top hit ("Chernobyl disaster scene" and
     * "Chernobyl disaster night"), and one photograph behind four consecutive scenes is the
     * slideshow this video is not supposed to be, so the port is asked for something else first.
     */
    search(
        query: string,
        options?: { exclude?: readonly string[] }
    ): Promise<BackdropHit | string | readonly (BackdropHit | string)[] | null>;
}

/**
 * How many of the query's words a photograph has to carry before it is drawn.
 *
 * The planner's query is two to four English words, so a photo that shares none of them with the
 * words it was searched for is a picture of something else: that is how a scene about rain ended up
 * illustrated by a whiteboard. Two words is the same bar the images step uses for its scenes.
 */
export const MIN_BACKDROP_SCORE = 2;

/**
 * How many of the query's words a photograph must carry, given what the provider told us about it.
 *
 * The two libraries describe their pictures differently. Unsplash sends a sentence and a tag list;
 * Pexels sends a short caption and no tags at all. Judging both by "two of the query's words" made
 * Pexels answer nothing for photographs it had just returned: "Giza plateau" against a caption that
 * says "The Great Pyramid of Giza" carries one word of two, and the search was recorded as a library
 * with nothing for the subject. On 25 Dec that read as "the library has nothing" for seven scenes of
 * a sixteen-scene film, and the plan drew words on the ground instead.
 *
 * So a provider that sends no tags is judged on half the query's words, rounded up, with the same
 * one-word floor a one-word query gets. A provider that sends tags keeps the two-word bar: its record
 * is rich enough to clear it, and a weaker bar there would let an unrelated photograph through.
 */
export const backdropFloorFor = (query: string, hit: { tags?: string[] }): number => {
    const words = queryWords(query).length;
    if (words <= 1) return 1;
    const described = (hit.tags ?? []).length > 0;
    return described ? MIN_BACKDROP_SCORE : Math.max(1, Math.ceil(words / 2));
};

/** Words that say nothing about the picture, so they never count towards a match. */
const BACKDROP_STOPWORDS = new Set([
    'the', 'and', 'with', 'for', 'from', 'that', 'this', 'its', 'his', 'her', 'are', 'was',
    'photo', 'image', 'picture', 'stock', 'background', 'view', 'shot', 'close', 'closeup',
    'some', 'two', 'one', 'has', 'have', 'into', 'over', 'under', 'while',
]);

const queryWords = (query: string): string[] =>
    Array.from(
        new Set(
            query
                .toLowerCase()
                // Letters and digits in any script. Splitting on [^a-z0-9] threw away every Arabic
                // word, so an Arabic query produced no words at all and every photograph scored -1:
                // the picture behind a scene was the provider's first result, never the script's.
                .split(/[^\p{L}\p{N}]+/u)
                .filter((word) => word.length > 2 && !BACKDROP_STOPWORDS.has(word))
        )
    );

/**
 * How many of the query's words the picture carries, or -1 when the provider sent nothing to judge.
 *
 * The description is the only evidence of subject that reaches this half of the pipeline, so it is
 * read the way the images step reads alt text: a word present in it counts, and a provider that
 * sends no description is not punished for it.
 */
/**
 * What this is, and what it is not.
 *
 * It is NOT a relevance check for the film. It compares the search phrase with the caption the library
 * wrote for the photograph - its description and tags - and never compares the photograph with the
 * sentence the scene is about. Two words of overlap and a photograph passes however wrong it is: a
 * sentence about particles was illustrated with a picture of a full letterbox, because "press" and
 * "full" were in its description. Anything that reads this function as evidence that a retrieved
 * picture is about the scene is reading it wrong, and that misreading is written here so nobody makes
 * it again.
 */
export const backdropScore = (query: string, hit: { alt?: string; tags?: string[] }): number => {
    const text = `${hit.alt ?? ''} ${(hit.tags ?? []).join(' ')}`.toLowerCase().trim();
    if (!text) return -1;
    const words = queryWords(query);
    if (!words.length) return -1;
    // Whole words, not substrings. A description containing عامل (a worker) also contains عام (a
    // year), so substring matching scored a picture of workers against a query about years and put
    // the wrong photograph behind the scene. This is the same defect the board glyph had.
    const tokens = new Set(
        text
            .split(/[^\p{L}\p{N}]+/u)
            .map((token) => token.replace(/^ال/u, ''))
            .filter(Boolean)
    );
    return words.filter((word) => tokens.has(word.replace(/^ال/u, ''))).length;
};

/**
 * Whether a scene carries a photograph at all.
 *
 * A hybrid video is not a slideshow with diagrams pasted on top: the photographs carry the narrative
 * beats and the components carry the explanations. A scene that draws a chart, a flow or a table is
 * the explanation, and a photograph behind it only competes with it. So a photo goes on a scene that
 * draws nothing but type, and only when the script put it in a story or summary section.
 */
const PHOTO_SECTIONS = new Set(['القصة', 'الخلاصة']);

/**
 * A scene wants a photograph when the plan gave it a query.
 *
 * It used to mean "a kinetic scene in a story section", and every other scene had its backdrop
 * stripped: a film with seventeen scenes and four queries drew the same four pictures round and
 * round, then fell back to the theme ground for the rest. Ali's rule is one query per scene, written
 * for that scene's sentence, so the query itself is the whole test now.
 */
export const sceneWantsPhoto = (scene: Scene): boolean => Boolean(scene.backdrop?.query?.trim());

/** The plan with its photographs as the plan wrote them: one query per scene, kept on every scene. */
export const hybridMix = (project: ScenesProject): ScenesProject => project;

/** The ad's own photographs, in scene order: what a hybrid video puts behind its scenes. */
export const ownImageUrls = (motion: {
    scenes: ReadonlyArray<{ layers: ReadonlyArray<{ type: string; assetUrl?: string }> }>;
}): string[] =>
    motion.scenes.flatMap((scene) =>
        scene.layers
            .filter((layer) => layer.type === 'image' && typeof layer.assetUrl === 'string')
            .map((layer) => layer.assetUrl as string)
    );

/** The distinct backdrop queries a project asks for, in the order they first appear. */
export const backdropQueries = (project: ScenesProject): string[] => {
    const seen = new Set<string>();
    for (const scene of project.scenes) {
        if (!sceneWantsPhoto(scene)) continue;
        const query = scene.backdrop?.query?.trim();
        if (query) seen.add(query);
    }
    // A screen component draws a screenshot inside a window and looks it up in the same image map as
    // the backdrops, so its query has to be resolved with them. Left out, the window draws empty and
    // the engine records the miss in __SCENES_MISSING__.
    for (const query of screenQueries(project)) seen.add(query);
    return [...seen];
};

/** The distinct screenshots a plan draws inside a device frame, in the order they first appear. */
export const screenQueries = (project: ScenesProject): string[] => {
    const seen = new Set<string>();
    for (const scene of project.scenes) {
        for (const component of scene.components) {
            if (component.kind !== 'screen') continue;
            const query = component.props.query.trim();
            if (query) seen.add(query);
        }
    }
    return [...seen];
};

/**
 * Every photo-wanting scene gets its own search. The cap used to be six, so a seventeen-scene film
 * ran out of photographs after the sixth and drew the rest on the theme ground; a film that runs out
 * of images halfway is the same defect as a film that repeats four. The searches run one at a time,
 * so the provider is paged rather than flooded.
 */
export const MAX_BACKDROP_QUERIES = Number.POSITIVE_INFINITY;

/** Resolve a list of queries, one at a time, never handing back a photograph already in use. */
/**
 * Whether a provider refused because the allowance is spent rather than because the query found nothing.
 *
 * These are different facts and they used to be written down as the same one. On 24 Dec seven of twelve
 * photographs resolved, the five misses were recorded as queries that found nothing, and the whole
 * afternoon went into the queries - which were fine. The allowance was gone. A rate limit stops the
 * search instead of being counted against the sentence, and the caller can fall to the second provider
 * or wait.
 */
export const isRateLimitedError = (error: unknown): boolean => {
    const candidate = error as { statusCode?: unknown; status?: unknown; name?: unknown; message?: unknown };
    if (candidate?.statusCode === 429 || candidate?.status === 429) return true;
    if (String(candidate?.name ?? '').toLowerCase().includes('quota')) return true;
    return /rate limit|too many requests|quota/i.test(String(candidate?.message ?? ''));
};

/**
 * A provider that is not there at all, as distinct from one that has answered and spent its allowance.
 *
 * On 25 Dec this deployment had no Unsplash key. Every search threw "not configured", the resolver
 * counted it as a query that found nothing, and the render refused to draw a photograph scene with no
 * photograph - while the Pexels key the deployment does hold was never asked for, because the second
 * provider was only ever consulted when the first said its allowance was spent. An absent provider is
 * not a spent one, and the record now says which of the two happened.
 */
export const isProviderUnavailableError = (error: unknown): boolean => {
    const candidate = error as { statusCode?: unknown; status?: unknown; code?: unknown; message?: unknown };
    if (candidate?.statusCode === 503 || candidate?.status === 503) return true;
    if (String(candidate?.code ?? '') === 'SERVICE_UNAVAILABLE') return true;
    return /not configured|unavailable|no api key|missing key/i.test(String(candidate?.message ?? ''));
};

/** What the resolution learned about the provider, beside the map it produced. */
export interface ResolveQueriesSignal {
    /** True once a provider said its allowance is spent: the rest of the film was not searched. */
    rateLimited: boolean;
    /** The queries that were never searched because of it, so the caller can hand them on. */
    unsearched: string[];
    /**
     * Set when a provider could not be asked at all, in the provider's own words. Kept apart from
     * `rateLimited` because they are different facts about the world, and because the caller has to
     * say which one stopped the search.
     */
    unavailable?: string | null;
}

export const resolveQueries = async (
    queries: readonly string[],
    port: BackdropPort,
    exclude: readonly string[] = [],
    /** Filled with the creator each resolved photograph reports, keyed like the image map. */
    credits?: Record<string, string>,
    /** Filled with what happened to the provider: a spent allowance is not a failed query. */
    signal?: ResolveQueriesSignal,
    /** Filled with what each candidate looked like and how it scored, for the record. */
    audit?: string[]
): Promise<Record<string, string>> => {
    // One query at a time, so a photograph already used behind another scene is not handed back for
    // this one: the provider's first hit for two similar queries is often the same picture.
    // The same photograph comes back with different sizing parameters for two queries, so the identity
    // that matters is the path, not the whole URL: comparing whole URLs let one picture behind four
    // scenes through as four different strings.
    const photoKey = (url: string) => url.split('?')[0];
    const used = new Set<string>(exclude.map(photoKey));
    const images: Record<string, string> = {};
    let rejected = 0;
    const outcomes: string[] = [];
    // What one search means: a photograph this film can use, or why it cannot.
    const attempt = async (text: string): Promise<{ url?: string; credit?: string; why: 'ok' | 'empty' | 'not-allowed' | 'duplicate' | 'rejected' | 'error' | 'rate-limited' | 'unavailable' }> => {
        try {
            const searchOnce = () => port.search(text, { exclude: [...used] });
            let found = await searchOnce();
            if (!found) {
                // A provider that rate-limits answers nothing for a query it could serve a moment
                // later, and the searches run one at a time.
                await new Promise((resolve) => setTimeout(resolve, 250));
                found = await searchOnce();
            }
            // The provider answers with several pictures and was read for its first one only. On 26 Dec
            // "quarry" searched, returned pictures, and every one was dropped: the top result for a
            // quarry is captioned "a construction vehicle in a rocky area" while the third says "a
            // massive terraced marble quarry with numerous cut blocks", and one unlucky first result
            // killed the whole query. Every hit is now scored against the same floor and the best one
            // that clears it is drawn. The floor is unchanged, the caption test is unchanged, and the
            // relevance guard that decides whether a picture is about the scene is still CLIP at render.
            const hits: BackdropHit[] = (Array.isArray(found) ? found : [found])
                .map((entry) => (typeof entry === 'string' ? { url: entry } : entry))
                .filter((hit): hit is BackdropHit => Boolean(hit && typeof hit.url === 'string' && hit.url.length > 0));
            if (hits.length === 0) return { why: 'empty' };
            // A photograph that carries none of the words it was searched for is a picture of
            // something else. One word of a multi-word query is enough when the query itself is the
            // word: "blue" under a photograph of the sky is the sky.
            let best: { url: string; credit?: string; score: number } | null = null;
            let sawRejected = false;
            let sawUnusable = false;
            for (const hit of hits) {
                const url = hit.url;
                if (!url.startsWith('https://') || !isAllowedAssetUrl(url)) {
                    sawUnusable = true;
                    continue;
                }
                if (used.has(photoKey(url))) {
                    audit?.push(`${text} -> duplicate of a picture already in the film`);
                    continue;
                }
                const score = backdropScore(text, hit);
                const floor = backdropFloorFor(text, hit);
                const described = `alt="${String(hit.alt ?? '').slice(0, 70)}" tags="${(hit.tags ?? []).slice(0, 5).join(', ')}"`;
                if (score >= 0 && score < floor) {
                    audit?.push(`${text} -> ${described} score=${score}/${floor} REJECTED (carries too few of the query's words)`);
                    sawRejected = true;
                    continue;
                }
                audit?.push(`${text} -> ${described} score=${score === -1 ? 'no description' : `${score}/${floor}`} ACCEPTED`);
                if (!best || score > best.score) best = { url, credit: hit.credit, score };
            }
            // The creator travels out with the photograph, not on its own: a hit that is rejected is
            // never drawn, and crediting it put another photographer's name on the picture that was
            // drawn.
            if (best) return { url: best.url, why: 'ok', credit: best.credit };
            return { why: sawRejected ? 'rejected' : sawUnusable ? 'not-allowed' : 'empty' };
        } catch (error) {
            // A spent allowance is not this query's fault, and writing it down as one is what sent a
            // whole afternoon after the wrong cause. It stops the search and is reported as itself.
            if (isRateLimitedError(error)) {
                // The provider's own numbers travel with the outcome: "rate-limited" alone is what let
                // a guess about the allowance stand for a whole afternoon.
                outcomes.push(`${text}=rate-limited:${String((error as Error)?.message ?? '').slice(0, 160)}`);
                return { why: 'rate-limited' };
            }
            if (isProviderUnavailableError(error)) {
                const detail = String((error as Error)?.message ?? 'unknown').slice(0, 160);
                if (signal) signal.unavailable = detail;
                outcomes.push(`${text}=provider-unavailable:${detail}`);
                return { why: 'unavailable' };
            }
            outcomes.push(`${text}=error:${error instanceof Error ? error.message.slice(0, 40) : 'unknown'}`);
            return { why: 'error' };
        }
    };
    type Attempt = { url?: string; credit?: string; why?: 'ok' | 'empty' | 'not-allowed' | 'duplicate' | 'rejected' | 'error' | 'rate-limited' | 'unavailable' };
    const place = (query: string, placed: Attempt): boolean => {
        if (!placed.url) return false;
        used.add(photoKey(placed.url));
        images[query] = placed.url;
        // Keyed by the scene's own query, because that is what the renderer looks up, and written only
        // for a photograph that is actually placed.
        if (credits && placed.credit) credits[query] = placed.credit;
        outcomes.push(`${query}=ok`);
        return true;
    };
    // One search per scene first, and the variants only for the scenes that genuinely found nothing.
    //
    // The resolver used to try the query, then each of its words, then a close-up and a texture variant
    // for every scene: up to four searches each, which is forty-eight for a twelve-scene film against a
    // free allowance of about fifty an hour. The film spends it twice - once when the plan is made and
    // once when the render resolves - so the allowance ran out mid-film and the tail lost its
    // photographs. The fallbacks are still there; they are for the scenes that need them.
    const missing: string[] = [];
    for (const query of queries) {
        if (signal?.rateLimited || signal?.unavailable) { signal.unsearched.push(query); continue; }
        const placed = await attempt(query);
        if (placed.why === 'rate-limited') {
            if (signal) signal.rateLimited = true;
            signal?.unsearched.push(query);
            continue;
        }
        if (placed.why === 'unavailable') {
            signal?.unsearched.push(query);
            continue;
        }
        if (place(query, placed)) continue;
        missing.push(query);
    }
    for (const query of missing) {
        if (signal?.rateLimited || signal?.unavailable) { signal.unsearched.push(query); continue; }
        const words = queryWords(query).slice().sort((a, b) => b.length - a.length);
        const candidates = [...words, ...(words.length ? [`${words[0]} close up`, `${words[0]} texture`] : [])];
        let placed: Attempt = {};
        let last: Attempt['why'] = 'empty';
        for (const candidate of candidates) {
            if (!candidate.trim()) continue;
            placed = await attempt(candidate);
            last = placed.why ?? 'empty';
            if (placed.url || placed.why === 'rate-limited') break;
        }
        if (placed.why === 'rate-limited') {
            if (signal) signal.rateLimited = true;
            signal?.unsearched.push(query);
            continue;
        }
        if (!place(query, placed)) {
            if (last === 'rejected') rejected += 1;
            outcomes.push(`${query}=${last}`);
        }
    }
    if (rejected > 0) {
        logger.info(`backdrops: ${rejected} photograph(s) dropped for carrying none of the words they were searched for`);
    }
    // Per query, one line: a map of seven photographs for twelve scenes was argued about for an hour
    // because nothing recorded whether a missing one was never searched, searched and empty, or
    // searched and rejected. Every query's fate is written down now.
    logger.info(`backdrops per query: ${outcomes.join('; ')}`);
    return images;
};

export const resolveBackdrops = async (
    project: ScenesProject,
    port: BackdropPort,
    limit: number = MAX_BACKDROP_QUERIES
): Promise<Record<string, string>> => resolveQueries(backdropQueries(project).slice(0, limit), port);

export interface JobBackdropOptions {
    /**
     * The advertisement's own photographs, in scene order. A hybrid video is the ad's pictures with
     * motion over them, so these come first: the ad already paid for them, they match the script, and
     * they cost no provider call. A fresh search is the fallback for an ad that has none.
     */
    images?: readonly string[];
    /** Where an empty result is reported. Silence here once cost a night of guessing. */
    warn?: (message: string) => void;
    /** Filled with the creator each photograph reports, so the renderer can draw its source line. */
    credits?: Record<string, string>;
    /**
     * Filled with what the search found and what the pipeline thought of it, one line per candidate:
     * the query, the photograph's own description and tags, the relevance score and the floor it had
     * to clear. Written onto the job so the question "is it finding too few, or settling for any
     * picture" can be answered from the record instead of from opinion.
     */
    audit?: string[];
    /**
     * A second provider, used only when the first says its allowance is spent.
     *
     * Unsplash answers better photographs, so it is asked first and always. Pexels is not a split of
     * the work: it is what stops a film losing the tail of its pictures because one free allowance ran
     * out at scene eight.
     */
    fallbackPort?: BackdropPort;
}

/**
 * The backdrops a queued job must carry.
 *
 * A hybrid render is drawn by the worker, which has no image provider of its own, so the photographs
 * are resolved here once and travel with the job. Images and animation resolve nothing at all, so a
 * job for either is exactly what it was before this existed.
 */
/**
 * One photograph per scene, not one per subject.
 *
 * The image map is keyed by the query, so every scene that asks for the same subject got the same
 * photograph: on the sky ad four images carried eighty seconds, one of them for thirty. Ali named it
 * himself - "three scenes on the same rainbow plate" - and it is the defect a viewer notices first.
 *
 * A repeated query becomes its own query - the subject with a counter - so the search returns another
 * photograph for that scene and the map holds one entry per scene. Scenes are left alone when they
 * already ask for something distinct, and a film with fewer subjects than scenes simply searches
 * more; that is the cost of not showing the same plate twice.
 */
/**
 * The query the draw plan uses for the film's own ground, and which is never a photograph.
 *
 * Written here as a value rather than imported from plan-audit because this file is copied into the
 * worker whole and the worker carries no plan-audit. The string is the contract, not the module.
 */
const GROUND_QUERY = '__ground__';

export const distinctSceneBackdropQueries = <
    P extends { scenes: Array<{ id?: string; backdrop?: { query?: string } }> }
>(
    project: P
): { project: P; renamed: string[] } => {
    const renamed: string[] = [];
    const seen = new Map<string, number>();
    const baseOf = (query: string): string => query.trim().replace(/\s+\d+$/, '');
    const scenes = project.scenes.map((scene) => {
        const query = String(scene.backdrop?.query ?? '').trim();
        if (!query) return scene;
        // The ground is the film's own floor, not a photograph. Renaming it made the resolver search
        // "__ground__ 2" as if it were a subject, hand back an arbitrary picture, and put that picture
        // behind a drawn scene - and when the photograph gate dropped it the scene rendered black. It
        // also turned one ground into five searches a pass.
        if (baseOf(query).toLowerCase() === GROUND_QUERY) return scene;
        // The counter is not part of the identity, so this is safe to run twice on the same plan: a
        // query that already carries one keeps it, and a second pass sees the same film the first one
        // did. The doubled "__ground__ 2 2" in the 26 Dec job was this function counting its own output.
        const key = baseOf(query).toLowerCase();
        const count = (seen.get(key) ?? 0) + 1;
        seen.set(key, count);
        if (count === 1 || query !== baseOf(query)) return scene;
        const variant = `${baseOf(query)} ${count}`;
        renamed.push(`${String(scene.id ?? '?')}:${query}->${variant}`);
        return { ...scene, backdrop: { ...scene.backdrop, query: variant } };
    });
    if (!renamed.length) return { project, renamed };
    return { project: { ...project, scenes }, renamed };
};

/** The ad's own photographs, filtered the way the image map will use them. */
export const ownBackdropImages = (images: readonly string[] | undefined): string[] =>
    [...new Set(images ?? [])].filter((url) => url.startsWith('https://') && isAllowedAssetUrl(url));

/**
 * Which queries the ad's own photographs fill, by position: the first pictures go to the first queries.
 *
 * Exported because the plan audit has to know which scenes are handed a picture without a search, and a
 * second copy of this rule is how an audit ends up judging a scene on a photograph the render never
 * gives it.
 */
export const ownPictureAssignment = (queries: readonly string[], own: readonly string[]): Record<string, string> => {
    const served: Record<string, string> = {};
    queries.forEach((query, index) => {
        if (index < own.length) served[query] = own[index];
    });
    return served;
};

/**
 * The queries the resolver never asked, in its own words.
 *
 * A spent allowance and a provider that could not be reached both stop the search, and both leave the
 * scenes behind them with no photograph and no line saying why. The scene then reads exactly like a
 * scene whose query found nothing, and the plan audit judges it as one. Written down here so the
 * difference between "no picture exists" and "nobody looked" is in the record.
 */
const logUnsearched = (signal: ResolveQueriesSignal, queries: readonly string[]): void => {
    if (signal.unsearched.length === 0) return;
    const why = signal.rateLimited ? 'the allowance is spent' : (signal.unavailable ?? 'the provider could not be asked');
    logger.warn(
        `backdrops: ${signal.unsearched.length} of ${queries.length} queries were never searched (${why}): ${signal.unsearched.join('; ')}`
    );
};

export const backdropsForJob = async (
    videoStyle: string,
    scenesProject: unknown,
    port: BackdropPort,
    options: JobBackdropOptions = {}
): Promise<Record<string, string>> => {
    if (videoStyle === 'images') return {};
    const validated = validateScenesProject(scenesProject);
    if (!validated.ok) {
        options.warn?.(`the scenes plan did not validate: ${validated.errors[0] ?? 'unknown reason'}`);
        return {};
    }
    const queries = backdropQueries(validated.project);
    if (queries.length === 0) return {};
    // The questions before the answers. A query that never appears in the per-query line below was never
    // attempted, and until this line existed a question nobody asked was indistinguishable from one that
    // was asked and answered badly: on 26 Dec two scenes of the quarry were absent from the answers and
    // the log could not say whether the resolver had been asked about them at all.
    logger.info(`backdrops: ${queries.length} quer${queries.length === 1 ? 'y' : 'ies'} to resolve: ${queries.join('; ')}`);

    // The ad's own pictures first: a hybrid video is those pictures with motion over them.
    const own = ownBackdropImages(options.images);
    if (own.length > 0) {
        // One picture per query, never the same one behind two scenes: an ad with five photographs and
        // twelve scenes used to cycle the five, so a viewer saw the same photograph again two scenes
        // later. The pictures the ad paid for come first and the rest are searched for.
        const images = ownPictureAssignment(queries, own);
        const leftover = queries.filter((query) => !images[query]);
        // Which questions the ad's own photographs answered, so the ones that were searched can be read
        // apart from the ones that never needed to be. Without it, a query missing from the answers reads
        // the same whether the ad's own picture filled it or nobody ever asked.
        logger.info(
            `backdrops: ${own.length} of ${queries.length} quer${queries.length === 1 ? 'y' : 'ies'} served from the ad's own pictures, ${leftover.length} searched`
        );
        if (leftover.length > 0) {
            const ownSignal: ResolveQueriesSignal = { rateLimited: false, unsearched: [] };
            Object.assign(images, await resolveQueries(leftover, port, own, options.credits, ownSignal, options.audit));
            logUnsearched(ownSignal, leftover);
        }
        return images;
    }

    const signal: ResolveQueriesSignal = { rateLimited: false, unsearched: [] };
    const resolved = await resolveQueries(
        queries.slice(0, MAX_BACKDROP_QUERIES),
        port,
        [],
        options.credits,
        signal,
        options.audit
    );
    logUnsearched(signal, queries);
    if (signal.rateLimited || signal.unavailable) {
        const stillMissing = queries.filter((query) => !resolved[query]);
        const absent = signal.unavailable;
        options.warn?.(
            absent
                ? `the first provider could not be asked (${absent}); ` +
                      `${stillMissing.length} scene(s) went to the second provider`
                : `the first provider's allowance is spent after ${Object.keys(resolved).length} photograph(s); ` +
                      `${stillMissing.length} scene(s) were not searched`
        );
        if (options.fallbackPort && stillMissing.length > 0) {
            const second = await resolveQueries(
                stillMissing,
                options.fallbackPort,
                Object.values(resolved),
                options.credits,
                undefined,
                options.audit
            );
            const recovered = Object.keys(second).length;
            Object.assign(resolved, second);
            const why = absent ? `after the first could not be asked (${absent})` : 'after the first ran out of allowance';
            options.warn?.(`the second provider answered ${recovered} of ${stillMissing.length} photograph(s) ${why}`);
            // Which provider supplied the film's photographs, and why the first one did not: a fallback
            // that works silently is a fallback nobody knows is carrying the film.
            options.audit?.push(
                `photographs: ${recovered} of ${stillMissing.length} came from the second provider ${why}`
            );
        }
    }
    // A query that found nothing is searched again before the scene goes without a picture.
    //
    // "detective files" found nothing, and the render refused the film for it: the composer had decided
    // that scene as a photograph, and the alternatives were a drawing it never asked for or another
    // scene's picture, which is the repetition he rejects. A phrase is a modifier and a head noun, and a
    // library usually answers for one of them - the head noun first, then the modifier, then the first
    // two words - and the picture found for the shorter phrase is the picture for this scene's subject.
    // It is stored under the scene's own query, so the plan does not change and no scene borrows.
    const stillMissing = queries.filter((query) => !resolved[query] && query.trim().toLowerCase() !== GROUND_QUERY);
    if (stillMissing.length > 0) {
        const alternativesFor = (query: string): string[] => {
            const words = query.trim().split(/\s+/).filter(Boolean);
            const tried = [query.trim().toLowerCase()];
            const out: string[] = [];
            const push = (candidate: string) => {
                const clean = candidate.trim();
                if (clean.length < 3 || tried.includes(clean.toLowerCase())) return;
                tried.push(clean.toLowerCase());
                out.push(clean);
            };
            if (words.length > 1) {
                push(words[words.length - 1]);
                push(words[0]);
                push(words.slice(0, 2).join(' '));
            }
            return out.slice(0, 3);
        };
        const recover: Record<string, string> = {};
        for (const query of stillMissing) {
            for (const candidate of alternativesFor(query)) {
                const attempt = await resolveQueries(
                    [candidate],
                    port,
                    Object.values(resolved),
                    options.credits,
                    undefined,
                    options.audit
                ).catch((): Record<string, string> => ({}));
                const picture = attempt[candidate];
                if (!picture) continue;
                recover[query] = picture;
                options.audit?.push(`backdrops: "${query}" found nothing, so "${candidate}" answered for it`);
                break;
            }
        }
        const recovered = Object.keys(recover).length;
        if (recovered > 0) {
            Object.assign(resolved, recover);
            logger.info(`backdrops: ${recovered} quer${recovered === 1 ? 'y' : 'ies'} found a picture on a second, plainer search`);
        }
    }
    // Requested against resolved, in one line: a provider that answers nothing is silent by design,
    // and that silence once read as "the plan asked for one photograph" when it had asked for
    // seventeen.
    const resolvedCount = Object.keys(resolved).length;
    if (resolvedCount === 0) {
        options.warn?.(
            `no backdrop resolved for ${queries.length} quer${queries.length === 1 ? 'y' : 'ies'} and the ad has no images of its own; the scene will draw on the theme ground`
        );
    } else if (resolvedCount < queries.length) {
        options.warn?.(`backdrops: ${resolvedCount} of ${queries.length} scene search(es) resolved to a photograph`);
    }
    return resolved;
};

/**
 * Whether a photograph is a picture of the sentence, decided by a number rather than an opinion.
 *
 * The word-overlap score above compares the search phrase with the library's own caption for the
 * picture, and the comment on it says plainly that this is not a relevance check: a sentence about
 * particles was illustrated with a full letterbox because "press" and "full" were in its description.
 * This is the check that compares the picture with the scene itself. CLIP embeds the image and the
 * sentences into one space, so the picture scores against the sentence the scene is about and against
 * the film's other sentences at the same time; the best of those is the score, and the runner-up says
 * whether the picture is about THIS sentence or merely about the film's subject. A photograph has to
 * clear a floor and beat the runner-up by a margin, and one that cannot is dropped so the scene falls
 * back to its ground rather than showing a picture of something else.
 *
 * The number informs and the rule decides: nothing here asks a model to choose a picture.
 */
export interface PhotoRelevance {
    score(url: string, text: string, contrasts: readonly string[]): Promise<{ best: number; runnerUp: number } | null>;
}

/** Below this the picture is not about the sentence. */
export const MIN_PHOTO_SCORE = 0.3;
/** And it has to beat the film's other sentences by this much, or it is only about the subject. */
export const MIN_PHOTO_MARGIN = 0.04;

/**
 * CLIP through the transformer runtime the worker already installs for alignment, so this costs no
 * new dependency: the model is the same kind of download as the alignment one and lives in the same
 * cache directory. Returns null when the model cannot load, and the caller keeps today's behaviour.
 */
export const clipPhotoRelevance = async (options: { cacheDir?: string } = {}): Promise<PhotoRelevance | null> => {
    try {
        const transformers = '@huggingface/transformers';
        const loaded = (await import(transformers)) as unknown as {
            env: { cacheDir?: string };
            pipeline: (task: string, model: string, options?: Record<string, unknown>) => Promise<unknown>;
        };
        if (options.cacheDir) loaded.env.cacheDir = options.cacheDir;
        const classify = (await loaded.pipeline('zero-shot-image-classification', 'Xenova/clip-vit-base-patch32', {
            dtype: 'q8',
        })) as (image: string, labels: string[]) => Promise<Array<{ label: string; score: number }>>;
        return {
            async score(url, text, contrasts) {
                const labels = [text, ...contrasts].map((label) => String(label || '').trim()).filter(Boolean);
                if (labels.length < 2) return null;
                const answer = await classify(url, labels);
                if (!Array.isArray(answer) || !answer.length) return null;
                const own = answer.find((row) => row.label === labels[0]);
                const others = answer.filter((row) => row.label !== labels[0]);
                if (!own) return null;
                const runnerUp = others.reduce((top, row) => Math.max(top, Number(row.score) || 0), 0);
                return { best: Number(own.score) || 0, runnerUp };
            },
        };
    } catch (error) {
        logger.info(`backdrops: the relevance model did not load, so photographs are taken as the library ranks them: ${error instanceof Error ? error.message.slice(0, 120) : 'unknown'}`);
        return null;
    }
};

/**
 * The photographs that show the sentence they were searched for, and the ones that go back.
 *
 * A rejected picture leaves its scene without one on purpose: the engine draws the scene on the film's
 * own ground, which is a plain frame rather than a wrong picture - and a wrong picture is the thing the
 * reviewer sees first.
 */
export const gateBackdrops = async (
    images: Record<string, string>,
    relevance: PhotoRelevance | null,
    audit?: string[],
    /**
     * The queries the model actually scored, collected as they are scored.
     *
     * A caller that needs to know which pictures were judged cannot read it back out of the audit
     * lines: those are prose, they change when the prose changes, and a picture that produced no line
     * at all would read as one the gate approved. The fact is carried instead of inferred.
     */
    scored?: Set<string>
): Promise<Record<string, string>> => {
    const entries = Object.entries(images);
    const baseOf = (query: string): string => query.trim().replace(/\s+\d+$/, '').trim();
    // A gate that skips silently reports its own absence as a fact about the picture. Every photograph
    // gets a line, including the ones that were never scored and why.
    if (!relevance) {
        entries.forEach(([query, url]) => audit?.push(`${query} -> ${url.split('/').pop()} SKIPPED: the relevance model did not load`));
        return images;
    }
    if (!entries.length) return images;
    // The labels are the film's own queries, in English, not its sentences.
    //
    // This used to score each photograph against the Arabic sentence its scene says, with the film's
    // other sentences as contrasts, through CLIP's English-only text encoder. Every score on the 26 Dec
    // film landed at the uniform baseline of the label set - 0.143 for seven labels - so the gate was
    // noise rather than judgement and dropped thirteen photographs of fourteen. The query is where the
    // translation already happened: the planner wrote it in English from the sentence.
    //
    // What this no longer catches: whether the picture is about the sentence. It checks that the picture
    // is the one its own query describes, better than it matches the film's other queries. Sentence-level
    // relevance for an Arabic film is not covered by anything after this, and the honest ways to cover it
    // are a multilingual text encoder or a translated sentence - both a download and a slower render.
    const labels = [...new Set(entries.map(([query]) => baseOf(query)).filter(Boolean))].filter(
        (label) => label.toLowerCase() !== GROUND_QUERY
    );
    const kept: Record<string, string> = {};
    for (const [query, url] of entries) {
        const own = baseOf(query);
        if (!own || own.toLowerCase() === GROUND_QUERY) {
            audit?.push(`${query} -> the film's own ground, not a photograph, so nothing was scored`);
            kept[query] = url;
            continue;
        }
        const contrasts = labels.filter((label) => label !== own).slice(0, 6);
        const answer = await relevance.score(url, own, contrasts).catch(() => null);
        if (!answer) {
            audit?.push(`${query} -> ${url.split('/').pop()} SKIPPED: the model returned no score`);
            kept[query] = url;
            continue;
        }
        scored?.add(query);
        const margin = answer.best - answer.runnerUp;
        const pass = answer.best >= MIN_PHOTO_SCORE && margin >= MIN_PHOTO_MARGIN;
        audit?.push(
            `${query} | query="${own}" against ${contrasts.length} other quer${contrasts.length === 1 ? 'y' : 'ies'} | best=${answer.best.toFixed(3)} runnerUp=${answer.runnerUp.toFixed(3)} margin=${margin.toFixed(3)} floor=${MIN_PHOTO_SCORE} need=${MIN_PHOTO_MARGIN} | ${pass ? 'KEPT' : 'DROPPED (does not stand out from the film\'s other queries)'}`
        );
        if (pass) kept[query] = url;
    }
    const dropped = entries.length - Object.keys(kept).length;
    if (dropped > 0) logger.info(`backdrops: ${dropped} photograph(s) dropped as pictures of something else`);
    return kept;
};

/**
 * One verdict per picture, from what the gate did rather than from what it said.
 *
 * `kept` is the gate's answer about the pictures it judged and `scored` the ones it actually scored;
 * a picture in neither was never looked at - the film's own ground, or a model that did not load - and
 * is reported as skipped, never as kept. "The gate approved it" and "the gate never looked" are
 * different facts, and a caller that cannot tell them apart reads a silent model as an approval.
 */
export const photoGateVerdicts = (
    images: Record<string, string>,
    kept: Record<string, string>,
    scored: ReadonlySet<string>
): Array<{ query: string; url?: string; verdict: 'kept' | 'dropped' | 'skipped' }> =>
    Object.keys(images).map((query) => ({
        query,
        url: images[query],
        verdict: !scored.has(query) ? 'skipped' : kept[query] ? 'kept' : 'dropped',
    }));
