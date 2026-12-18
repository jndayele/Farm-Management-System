import pino, { type DestinationStream, type Logger, type LoggerOptions } from 'pino';
import { APP_NAME } from '../constants/app.js';
import { getEnv } from './env.js';

const SENSITIVE_KEYS = [
  'password',
  'passwordHash',
  'token',
  'accessToken',
  'refreshToken',
  'secret',
  'apiKey',
] as const;

const REDACT_PATHS: string[] = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  ...SENSITIVE_KEYS.flatMap((key) => [key, `*.${key}`, `*.*.${key}`]),
];

export function buildLoggerOptions(options?: {
  level?: string;
  usePrettyTransport?: boolean;
}): LoggerOptions {
  const env = getEnv();
  const explicitLogLevel = process.env.LOG_LEVEL;
  const resolvedLevel =
    options?.level ??
    (env.NODE_ENV === 'test' && (explicitLogLevel === undefined || explicitLogLevel.trim() === '')
      ? 'silent'
      : env.LOG_LEVEL);

  const usePretty = options?.usePrettyTransport ?? env.NODE_ENV === 'development';

  const pinoOptions: LoggerOptions = {
    level: resolvedLevel,
    base: {
      service: APP_NAME,
      env: env.NODE_ENV,
    },
    redact: {
      paths: REDACT_PATHS,
      censor: '[REDACTED]',
    },
  };

  if (usePretty) {
    pinoOptions.transport = {
      target: 'pino-pretty',
      options: {
        colorize: true,
        translateTime: 'SYS:standard',
        ignore: 'pid,hostname',
      },
    };
  }

  return pinoOptions;
}

export function createRootLogger(
  destination?: DestinationStream,
  options?: { level?: string },
): Logger {
  const pinoOptions = buildLoggerOptions({
    level: options?.level,
    usePrettyTransport: destination ? false : undefined,
  });

  return destination ? pino(pinoOptions, destination) : pino(pinoOptions);
}

export const logger: Logger = createRootLogger();

export function createLogger(module: string): Logger {
  return logger.child({ module });
}
