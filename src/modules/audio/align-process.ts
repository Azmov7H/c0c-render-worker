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

import type { AlignmentJobResult, AlignmentProgress } from './align-job';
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
    /** One call per progress line the child prints, so the caller can show real windows. */
    onProgress?: (progress: AlignmentProgress) => void;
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
const parseChildOutput = (stdout: string, onProgress?: (progress: AlignmentProgress) => void): ChildMessage => {
    const lines = stdout
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
    if (!lines.length) return { ok: false, failure: 'load', message: 'the alignment process printed nothing' };
    // Line-delimited: every line but the last is a progress report, the last is the answer. A line
    // that will not parse is not fatal on its own - the answer line is what decides the outcome.
    let answer: ChildMessage | null = null;
    for (const line of lines) {
        let parsed: unknown;
        try {
            parsed = JSON.parse(line);
        } catch {
            continue;
        }
        const progress = (parsed as { progress?: AlignmentProgress }).progress;
        if (progress && onProgress) {
            onProgress(progress);
            continue;
        }
        if (progress) continue;
        answer = parsed as ChildMessage;
    }
    if (answer) return answer;
    return { ok: false, failure: 'load', message: 'the alignment process printed something that was not JSON' };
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
        child.on('close', (code, signal) => {
            const message = parseChildOutput(Buffer.concat(out).toString('utf8'), options.onProgress);
            // Killed by a signal with nothing printed: the timeout path kills with SIGKILL itself, so
            // a signal that arrives with no message is the runner's own OOM killer. Naming it memory
            // is the difference between "this narration could not be measured" and a job that
            // vanished.
            if (signal && !message.result) {
                finish(() =>
                    reject(new TranscriptionUnavailable('memory', `the alignment process was killed by ${signal}`))
                );
                return;
            }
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
