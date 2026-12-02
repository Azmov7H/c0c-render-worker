/**
 * T21 — PII redaction for logs.
 *
 * A shared redactor for bodies, query strings, headers and error objects.
 * The rule it generalises (SEC-07 already redacted zod validation errors) is
 * simple: never log passwords, tokens, cookie values or auth material — no
 * matter the log call site, transport (winston, audit channel, console) or
 * object shape.
 *
 * Design constraints:
 * - Iterative walk with an explicit depth cap: log payloads are attacker-
 *   influenceable input; a recursive function is a stack-exhaustion DoS.
 * - Mutation-free on inputs that are not plain objects we built (arrays of
 *   primitives pass through by reference, not clone).
 * - Best-effort, never throws: redaction runs inside log calls.
 */

/**
 * The redaction policy — one list, applied everywhere.
 *
 * `access[_-]?key` is here for the Unsplash access key: it is a credential
 * exactly like an API key, and a log line that carried it would publish it.
 */
export const SENSITIVE_KEY = /pass(word)?|pwd|secret|token|authorization|auth\b|cookie|session|card|cvv|cvc|ssn|api[_-]?key|access[_-]?key|refresh/i;


/** Numbers that should never be printed whole; last four digits may be. */
const LOOKS_LIKE_LONG_NUMBER = /^\d{12,19}$/;

const MAX_DEPTH = 6;
const MAX_ARRAY = 20;

export interface RedactSettings {
    /** Extra key patterns to redact on top of the default set. */
    extraKeys?: RegExp[];
    /** Keys to allow through (drop from the redaction set). */
    allowKeys?: RegExp[];
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

const matches = (key: string, patterns: RegExp[]): boolean => patterns.some((re) => re.test(key));

export function redactObject<T>(value: T, settings?: RedactSettings): unknown {
    const redactionKeys: RegExp[] = [SENSITIVE_KEY, ...(settings?.extraKeys ?? [])];
    const allowKeys = settings?.allowKeys ?? [];

    const walk = (node: unknown, depth: number): unknown => {
        if (depth > MAX_DEPTH) return '[max-depth]';
        if (typeof node === 'string' && LOOKS_LIKE_LONG_NUMBER.test(node)) {
            return `…${node.slice(-4)}`;
        }
        if (Array.isArray(node)) {
            return node.length > MAX_ARRAY
                ? `[${node.length} items]`
                : node.map((item) => walk(item, depth + 1));
        }
        if (!isPlainObject(node)) return node instanceof Error ? redactError(node) : node;

        const out: Record<string, unknown> = {};
        for (const [key, item] of Object.entries(node)) {
            if (matches(key, redactionKeys) && !matches(key, allowKeys)) {
                out[key] = '[REDACTED]';
            } else {
                out[key] = walk(item, depth + 1);
            }
        }
        return out;
    };

    try {
        return walk(value, 0);
    } catch {
        return '[redaction-failed]';
    }
}

/** Query strings arrive inside URL-shaped strings; split and redact pairs. */
export function redactUrl(url: string): string {
    try {
        const [path, query = ''] = url.split('?');
        if (!query) return url;
        const redacted = query
            .split('&')
            .map((pair) => {
                const [key] = pair.split('=');
                return matches(key, [SENSITIVE_KEY]) ? `${key}=${encodeURIComponent('[REDACTED]')}` : pair;
            })
            .join('&');
        return `${path}?${redacted}`;
    } catch {
        return '[url-redaction-failed]';
    }
}

export function redactHeaders(
    headers: Record<string, unknown> | undefined
): Record<string, unknown> {
    if (!headers) return {};
    return redactObject(headers) as Record<string, unknown>;
}

/** Errors keep name/message/stack (operational signal), drop everything else. */
export function redactError(error: unknown): unknown {
    if (!(error instanceof Error)) return redactObject(error);
    return {
        name: error.name,
        message: error.message,
        stack: error.stack,
    };
}

/* ────────────────────────────────────────────────────────────────────────────
 * T03 — upstream (provider) error redaction.
 *
 * Provider error bodies were previously logged with `JSON.stringify(errorData)`,
 * which can embed account identifiers, quota state and billing tier. Those bodies
 * are untrusted input from a third party and routinely contain more than a status
 * message.
 *
 * Keeps only what is needed to diagnose: the shape and a few status-like fields.
 * ──────────────────────────────────────────────────────────────────────────── */

const SAFE_KEYS = new Set([
    'status',
    'status_code',
    'statusCode',
    'code',
    'type',
    'error',
    'message',
    'detail',
    'reason',
    'request_id',
    'requestId',
]);

const MAX_VALUE_LENGTH = 200;

const truncate = (value: string): string =>
    value.length > MAX_VALUE_LENGTH ? `${value.slice(0, MAX_VALUE_LENGTH)}…` : value;

export const redactUpstreamError = (input: unknown): unknown => {
    if (input === null || input === undefined) return input;

    if (typeof input === 'string') return truncate(input);
    if (typeof input !== 'object') return input;

    const redact = (value: unknown, depth: number): unknown => {
        if (depth > 3) return '[truncated]';
        if (value === null || value === undefined) return value;
        if (typeof value === 'string') return truncate(value);
        if (typeof value === 'number' || typeof value === 'boolean') return value;
        if (Array.isArray(value)) return value.slice(0, 5).map((item) => redact(item, depth + 1));
        if (value instanceof Error) return redact({ message: value.message, name: value.name }, depth + 1);

        if (typeof value === 'object') {
            const out: Record<string, unknown> = {};
            for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
                // Dropped keys are not logged at all rather than logged as
                // '[redacted]', so a reviewer cannot mistake a real field for a
                // hidden one.
                if (SAFE_KEYS.has(key)) out[key] = redact(nested, depth + 1);
            }
            return out;
        }

        return undefined;
    };

    return redact(input, 0);
};

/** One-line summary suitable for a log message. */
export const summariseUpstreamError = (input: unknown): string => {
    if (typeof input === 'string') return truncate(input);

    const redacted = redactUpstreamError(input);
    try {
        return truncate(JSON.stringify(redacted) ?? String(redacted));
    } catch {
        return '[unserialisable upstream error]';
    }
};
