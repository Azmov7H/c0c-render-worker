/**
 * Runs the alignment job in a child process that exits before the render draws anything.
 *
 * See `align-child.ts` for why the boundary is a process and not a dropped reference. This side is
 * deliberately thin: it writes the request, reads one JSON object back, and turns a failed child into
 * the same `TranscriptionUnavailable` the in-process path raised, so callers do not branch on which
 * one they are talking to.
 */
import { spawn } from 'node:child_process';
import { join } from 'node:path';

import type { AlignmentJobResult } from './align-job';
import { TranscriptionUnavailable, classifyTranscriptionFailure, type TranscriptionFailure } from './transcribe';

export interface AlignmentChildRequest {
    audioPath: string;
    scriptWords: ReadonlyArray<string>;
    cacheDir: string;
    model?: 'medium' | 'small';
    budgetMs: number;
}

interface ChildMessage {
    ok: boolean;
    result?: AlignmentJobResult;
    failure?: TranscriptionFailure;
    message?: string;
    counters?: unknown;
}

export interface AlignmentChildOptions {
    /** Wall-clock ceiling for the whole child, including its load and decode. */
    timeoutMs: number;
    /** Overridden by tests to run a stub instead of the real child. */
    scriptPath?: string;
    nodePath?: string;
}

export const alignmentChildPath = (): string => process.env.ALIGN_CHILD_PATH ?? join(__dirname, 'align-child.js');

/**
 * The child's stdout, parsed. A child that dies without printing is a load failure: the process never
 * got far enough to say anything else, and the caller's response is the same as a model that would
 * not load.
 */
const parseChildOutput = (stdout: string): ChildMessage => {
    const trimmed = stdout.trim();
    if (!trimmed) return { ok: false, failure: 'load', message: 'the alignment process printed nothing' };
    try {
        return JSON.parse(trimmed) as ChildMessage;
    } catch {
        return { ok: false, failure: 'load', message: 'the alignment process printed something that was not JSON' };
    }
};

export const runAlignmentInOwnProcess = (
    request: AlignmentChildRequest,
    options: AlignmentChildOptions
): Promise<AlignmentJobResult> =>
    new Promise<AlignmentJobResult>((resolve, reject) => {
        const child = spawn(options.nodePath ?? process.execPath, [options.scriptPath ?? alignmentChildPath()], {
            stdio: ['pipe', 'pipe', 'pipe'],
        });
        const out: Buffer[] = [];
        const err: Buffer[] = [];
        let settled = false;
        const finish = (work: () => void): void => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            work();
        };
        const timer = setTimeout(() => {
            // SIGKILL, not SIGTERM: a decode in the middle of a window does not handle signals, and
            // the point of the timeout is that the memory is gone.
            child.kill('SIGKILL');
            finish(() => reject(new TranscriptionUnavailable('budget', 'the alignment process ran past its budget')));
        }, options.timeoutMs);
        child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
        child.stderr.on('data', (chunk: Buffer) => err.push(chunk));
        child.on('error', (error) => {
            finish(() => reject(new TranscriptionUnavailable('load', `the alignment process could not start: ${error.message}`)));
        });
        child.on('close', (code) => {
            const message = parseChildOutput(Buffer.concat(out).toString('utf8'));
            const result = message.result;
            if (message.ok && result) {
                finish(() => resolve(result));
                return;
            }
            const failure = message.failure ?? classifyTranscriptionFailure(message.message ?? '');
            const detail = message.message ?? Buffer.concat(err).toString('utf8').slice(0, 300);
            const raised = new TranscriptionUnavailable(failure, `alignment process exited ${code}: ${detail}`);
            if (message.counters) (raised as TranscriptionUnavailable & { counters?: unknown }).counters = message.counters;
            finish(() => reject(raised));
        });
        child.stdin.end(JSON.stringify(request));
    });
