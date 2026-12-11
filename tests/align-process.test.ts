import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { alignmentChildPath, runAlignmentInOwnProcess } from '../src/modules/audio/align-process';
import { TranscriptionUnavailable } from '../src/modules/audio/transcribe';

const request = { audioPath: 'a.wav', scriptWords: ['one', 'two'], cacheDir: '.cache', budgetMs: 1000 };

/** A stand-in for the alignment child: it prints what the test tells it to and exits as told. */
const stub = (body: string): string => {
    const path = join(mkdtempSync(join(tmpdir(), 'align-child-')), 'child.mjs');
    writeFileSync(path, body);
    return path;
};

const result = {
    alignment: { words: [], coverage: 0, gaps: [], matched: 0, total: 0 },
    model: 'small' as const,
    requested: 'medium' as const,
    fallbackReason: 'medium: out of memory',
    cache: 'hit' as const,
    loadMs: 1,
    decodeMs: 2,
    wallMs: 3,
    peakRssMb: 4,
    windows: 1,
    failedWindows: 0,
    attempts: [],
};

describe('alignment in its own process', () => {
    it('forwards every progress line and still returns the answer that follows them', async () => {
        const progress = [
            { done: 1, windows: 3, elapsedMs: 400, audioSec: 90, failedWindows: 0 },
            { done: 2, windows: 3, elapsedMs: 900, audioSec: 90, failedWindows: 1 },
        ];
        const scriptPath = stub(
            `process.stdin.resume();process.stdin.on('end',()=>{` +
                `process.stdout.write(${JSON.stringify(`${JSON.stringify({ progress: progress[0] })}\n`)});` +
                `process.stdout.write(${JSON.stringify(`${JSON.stringify({ progress: progress[1] })}\n`)});` +
                `process.stdout.write(${JSON.stringify(JSON.stringify({ ok: true, result }))});});`
        );
        const seen: unknown[] = [];
        const got = await runAlignmentInOwnProcess(request, { timeoutMs: 5000, scriptPath, onProgress: (p) => seen.push(p) });
        expect(seen).toEqual(progress);
        expect(got.model).toBe('small');
    });

    it('reads a failure that follows progress lines, not the last progress line', async () => {
        const scriptPath = stub(
            `process.stdin.resume();process.stdin.on('end',()=>{` +
                `process.stdout.write(${JSON.stringify(`${JSON.stringify({ progress: { done: 1, windows: 3, elapsedMs: 400, audioSec: 90, failedWindows: 0 } })}\n`)});` +
                `process.stdout.write(${JSON.stringify(JSON.stringify({ ok: false, failure: 'budget', message: 'ran past the budget' }))});` +
                `process.exitCode=1;});`
        );
        await expect(runAlignmentInOwnProcess(request, { timeoutMs: 5000, scriptPath })).rejects.toMatchObject({
            failure: 'budget',
        });
    });

    it('returns the result the child printed', async () => {
        const scriptPath = stub(`process.stdin.resume();process.stdin.on('end',()=>process.stdout.write(${JSON.stringify(JSON.stringify({ ok: true, result }))}));`);
        const got = await runAlignmentInOwnProcess(request, { timeoutMs: 5000, scriptPath });
        expect(got.model).toBe('small');
        expect(got.fallbackReason).toBe('medium: out of memory');
    });

    it('gives the child the request it was handed', async () => {
        const scriptPath = stub(
            `let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>{const r=JSON.parse(d);process.stdout.write(JSON.stringify({ok:true,result:{...${JSON.stringify(result)},wallMs:r.budgetMs}}));});`
        );
        const got = await runAlignmentInOwnProcess({ ...request, budgetMs: 4242 }, { timeoutMs: 5000, scriptPath });
        expect(got.wallMs).toBe(4242);
    });

    it('turns a failed child into the same named failure the in-process path raises', async () => {
        const scriptPath = stub(`process.stdout.write(JSON.stringify({ok:false,failure:'memory',message:'heap out of memory'}));process.exitCode=1;`);
        await expect(runAlignmentInOwnProcess(request, { timeoutMs: 5000, scriptPath })).rejects.toBeInstanceOf(
            TranscriptionUnavailable
        );
        await expect(runAlignmentInOwnProcess(request, { timeoutMs: 5000, scriptPath })).rejects.toMatchObject({ failure: 'memory' });
    });

    it('calls a child that printed nothing a load failure rather than a success', async () => {
        const scriptPath = stub('process.exitCode=1;');
        await expect(runAlignmentInOwnProcess(request, { timeoutMs: 5000, scriptPath })).rejects.toMatchObject({ failure: 'load' });
    });

    it('kills a child that runs past its budget, so its memory is really gone', async () => {
        const scriptPath = stub('setTimeout(()=>{},60000);');
        const started = Date.now();
        await expect(runAlignmentInOwnProcess(request, { timeoutMs: 700, scriptPath })).rejects.toMatchObject({ failure: 'budget' });
        expect(Date.now() - started).toBeLessThan(5000);
    });

    it('defaults to the child entry point next to it', () => {
        expect(alignmentChildPath().endsWith('align-child.js')).toBe(true);
    });
});
    it('names a child killed by a signal as a memory failure, not a load failure', async () => {
        // What the runner's OOM killer looks like from the parent: no output, and a signal instead of
        // an exit code. Calling that a load failure would send the person to the wrong problem.
        const scriptPath = stub(`process.stdin.resume();process.stdin.on('end',()=>{process.kill(process.pid,'SIGKILL');});`);
        await expect(runAlignmentInOwnProcess(request, { timeoutMs: 5000, scriptPath })).rejects.toMatchObject({
            failure: 'memory',
        });
    });

