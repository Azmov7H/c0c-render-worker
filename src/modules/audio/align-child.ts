/**
 * The alignment job as its own process.
 *
 * The model is the biggest thing this worker ever holds: measured on the real runner, whisper-medium
 * at q8 peaks at 10.0 to 10.6 GB. A render job also draws chunks with Chromium and FFmpeg inside the
 * same 16 GB runner and the same 45-minute job, so the model has to be gone before the first frame is
 * drawn. Dropping a reference and trusting the collector is not a release: the weights live in an
 * ONNX session the runtime owns, and the only exit that is certain to return the memory is process
 * exit. So the job runs here, prints its result, and dies.
 *
 * Reads one JSON request on stdin, writes one JSON object on stdout, and sets a non-zero exit code
 * when the alignment failed so the parent can tell a failure from a result.
 */
import { runAlignmentJob } from './align-job';
import { classifyTranscriptionFailure } from './transcribe';

const main = async (): Promise<void> => {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
    let request: Parameters<typeof runAlignmentJob>[0];
    try {
        request = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
        process.stdout.write(JSON.stringify({ ok: false, failure: 'load', message: 'the request was not JSON' }));
        process.exitCode = 1;
        return;
    }
    try {
        const result = await runAlignmentJob({
            ...request,
            // One line per window on stdout, before the single result line. The parent reads
            // line-delimited JSON: a `progress` line is the work happening, the last line is the answer.
            onProgress: (progress) => process.stdout.write(`${JSON.stringify({ progress })}\n`),
        });
        process.stdout.write(JSON.stringify({ ok: true, result }));
    } catch (error) {
        process.stdout.write(
            JSON.stringify({
                ok: false,
                failure: classifyTranscriptionFailure(error),
                message: error instanceof Error ? error.message : String(error),
                // The counters an abandoned attempt had reached travel with the failure: the parent
                // records them, and without them the row reads as an attempt that did nothing.
                counters: (error as { counters?: unknown }).counters,
            })
        );
        process.exitCode = 1;
    }
};

void main();
