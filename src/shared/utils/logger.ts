import winston from 'winston';
import { env } from '../../core/config/env';
import { currentRequestId } from '../../core/middleware/request-context';
import { redactObject, SENSITIVE_KEY } from './redact';

const levels = {
    error: 0,
    warn: 1,
    info: 2,
    http: 3,
    debug: 4,
};

const colors = {
    error: 'red',
    warn: 'yellow',
    info: 'green',
    http: 'magenta',
    debug: 'white',
};

winston.addColors(colors);

/**
 * T21 — every log line carries the ambient request id (AsyncLocalStorage set
 * by the request-id middleware), without each log call site passing it. Lines
 * outside a request (startup, cron) simply have no request id.
 */
const withRequestId = winston.format((info) => {
    const requestId = currentRequestId();
    if (requestId) {
        info.requestId = requestId;
    }
    return info;
});

/**
 * T21 — PII redaction at the transport boundary. Anything sensitive an
 * individual call site passes as metadata is masked here, so a future log
 * call cannot leak a password even if the developer forgot the rule. Values
 * in messages stay untouched (they are free-form text; the redactor's job is
 * structured fields).
 */
const withRedaction = winston.format((info) => {
    for (const key of Object.keys(info)) {
        if (SENSITIVE_KEY.test(key) && key !== 'requestId' && key !== 'splat') {
            info[key] = '[REDACTED]';
        } else if (typeof info[key] === 'object' && info[key] !== null) {
            info[key] = redactObject(info[key]);
        }
    }
    return info;
});

const format = winston.format.combine(
    winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    winston.format.errors({ stack: true }),
    // Without `fillExcept` this moves every key except level/message into
    // `info.metadata` — including the timestamp/stack set above, which the dev
    // printf still reads from the top level, so every line would print
    // `undefined [level]`. requestId is written at the top level by
    // `withRequestId` below and read there as well.
    winston.format.metadata({ fillExcept: ['level', 'message', 'timestamp', 'stack'] }),
    withRequestId(),
    withRedaction(),
    env.NODE_ENV === 'development'
        ? winston.format.combine(
              winston.format.colorize({ all: true }),
              winston.format.printf((info) => {
                  const {
                      timestamp,
                      level,
                      message,
                      stack,
                      requestId,
                  } = info as {
                      timestamp?: string;
                      level?: string;
                      message?: string;
                      stack?: string;
                      requestId?: string;
                  };
                  return `${timestamp} [${level}]${requestId ? ` (${requestId})` : ''}: ${stack || message}`;
              })
          )
        : winston.format.json()
);

const isServerless = !!process.env.VERCEL || process.env.NODE_ENV === 'production';

export const logger = winston.createLogger({
    level: env.NODE_ENV === 'development' ? 'debug' : 'info',
    levels,
    format,
    transports: [
        new winston.transports.Console(),
        // File transports disabled in serverless (no writable filesystem on cold start)
        ...(isServerless ? [] : [
            new winston.transports.File({ filename: 'logs/error.log', level: 'error' }),
            new winston.transports.File({ filename: 'logs/combined.log' }),
        ]),
    ],
    defaultMeta: { service: 'ai-content-engine' },
});
