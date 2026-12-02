/**
 * T21 — per-request log correlation.
 *
 * An AsyncLocalStorage that carries the request id from the request-id
 * middleware into the winston format, so **every** log line written inside a
 * request — controller, service, error handler, anything — carries
 * `requestId` without each call site having to pass it. Concurrent Lambda
 * invocations interleave in one process, and this is what makes a failure
 * traceable to one user's request instead of guesswork.
 */
import { AsyncLocalStorage } from 'node:async_hooks';

export interface RequestContext {
    requestId: string;
}

const storage = new AsyncLocalStorage<RequestContext>();

/** Run `fn` with `context` as the ambient request context. */
export function runWithRequestContext<T>(context: RequestContext, fn: () => T): T {
    return storage.run(context, fn);
}

/** The ambient request id, or undefined outside a request (startup, cron jobs). */
export function currentRequestId(): string | undefined {
    return storage.getStore()?.requestId;
}
