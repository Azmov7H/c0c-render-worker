/**
 * The alignment step a render job runs before it draws anything.
 *
 * The word times the captions follow used to be whatever the preparation step stored on the ad. This
 * puts the measured times in their place: the narration is transcribed in a child process (see
 * align-child.ts for why a process and not a dropped reference), the script it read is the ad's own
 * analysis text, and the words that come back are the ones the caption band follows.
 *
 * A render that cannot align still renders: the caller keeps the stored analysis and gets a named
 * reason. What it must not do is draw with times that look measured and are not.
 */
import { mkdirSync } from 'node:fs';

import { runAlignmentInOwnProcess, type AlignmentChildOptions, type AlignmentChildRequest } from './align-process';
import { alignmentProvenance, type AlignmentJobResult, type AlignmentProvenance } from './align-job';

export interface RenderWordTiming {
    token: string;
    startSec: number;
    endSec: number;
}

export interface RenderAlignment {
    wordTimings: RenderWordTiming[];
    provenance: AlignmentProvenance;
    /** The share of the script's words placed on measured times: the job records this beside the model. */
    coverage: number;
}

/** The words the narration was read from, in order: the script, not the transcript. */
export const scriptWordsOf = (segments: ReadonlyArray<{ text?: unknown }> | undefined): string[] =>
    (segments ?? [])
        .flatMap((segment) => String(segment?.text ?? '').split(/\s+/))
        .map((word) => word.trim())
        .filter(Boolean);

export const alignNarrationForRender = async (
    options: {
        narrationPath: string | null;
        segments?: ReadonlyArray<{ text?: unknown }>;
        cacheDir: string;
        budgetMs: number;
        model?: 'medium' | 'small';
    },
    run: (request: AlignmentChildRequest, child: AlignmentChildOptions) => Promise<AlignmentJobResult> = runAlignmentInOwnProcess
): Promise<RenderAlignment | null> => {
    if (!options.narrationPath) return null;
    const scriptWords = scriptWordsOf(options.segments);
    // One word is not a script: aligning against it would place a single caption and interpolate the
    // rest, which is the same as not aligning at all but harder to notice.
    if (scriptWords.length < 2) return null;
    mkdirSync(options.cacheDir, { recursive: true });
    const result = await run(
        {
            audioPath: options.narrationPath,
            scriptWords,
            cacheDir: options.cacheDir,
            model: options.model ?? 'medium',
            budgetMs: options.budgetMs,
        },
        { timeoutMs: options.budgetMs }
    );
    const wordTimings = result.alignment.words
        .filter((word) => word.source !== 'interpolated')
        .map((word) => ({ token: word.text, startSec: word.startSec, endSec: word.endSec }));
    // No measured word means no alignment: handing back an interpolated timeline as if it were heard
    // is the failure this whole path exists to avoid.
    if (!wordTimings.length) return null;
    return { wordTimings, provenance: alignmentProvenance(result), coverage: result.alignment.coverage };
};
