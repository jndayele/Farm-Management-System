import { Writable } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { resetEnvCache } from '../../../src/config/env.js';
import {
  buildLoggerOptions,
  createLogger,
  createRootLogger,
  logger,
} from '../../../src/config/logger.js';
import { APP_NAME } from '../../../src/constants/app.js';

function createMemoryStream(): { stream: Writable; getLines: () => string[] } {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer | string, _encoding, callback) {
      chunks.push(typeof chunk === 'string' ? chunk : chunk.toString('utf8'));
      callback();
    },
  });

  return {
    stream,
    getLines: () =>
      chunks
        .join('')
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0),
  };
}

describe('logger', () => {
  afterEach(() => {
    resetEnvCache();
  });

  it('defaults to silent level in test environment', () => {
    expect(logger.level).toBe('silent');

    const originalLogLevel = process.env['LOG_LEVEL'];
    try {
      delete process.env['LOG_LEVEL'];
      resetEnvCache();
      const opts = buildLoggerOptions();
      expect(opts.level).toBe('silent');
    } finally {
      if (originalLogLevel === undefined) {
        delete process.env['LOG_LEVEL'];
      } else {
        process.env['LOG_LEVEL'] = originalLogLevel;
      }
      resetEnvCache();
    }
  });

  it('adds the module field via createLogger', () => {
    const child = createLogger('auth-service');
    expect(child.bindings()).toMatchObject({ module: 'auth-service' });

    const { stream, getLines } = createMemoryStream();
    const streamLogger = createRootLogger(stream, { level: 'info' });
    const streamChild = streamLogger.child({ module: 'farm-service' });

    streamChild.info('hello world');

    const lines = getLines();
    expect(lines).toHaveLength(1);
    const parsed = JSON.parse(lines[0] ?? '{}') as Record<string, unknown>;
    expect(parsed['module']).toBe('farm-service');
    expect(parsed['service']).toBe(APP_NAME);
    expect(parsed['env']).toBe('test');
    expect(parsed['msg']).toBe('hello world');
  });

  it('redacts sensitive fields and headers from log output', () => {
    const { stream, getLines } = createMemoryStream();
    const testLogger = createRootLogger(stream, { level: 'info' });

    testLogger.info(
      {
        password: 'my-secret-password',
        token: 'my-secret-token',
        user: {
          passwordHash: 'hash-123',
          accessToken: 'acc-123',
          refreshToken: 'ref-123',
          secret: 'sec-123',
          apiKey: 'key-123',
        },
        req: {
          headers: {
            authorization: 'Bearer super-secret-jwt',
            cookie: 'refresh_token=secret-cookie',
          },
        },
        res: {
          headers: {
            'set-cookie': 'refresh_token=new-secret-cookie; HttpOnly',
          },
        },
      },
      'request handled',
    );

    const lines = getLines();
    expect(lines).toHaveLength(1);
    const raw = lines[0] ?? '';

    expect(raw).not.toContain('my-secret-password');
    expect(raw).not.toContain('my-secret-token');
    expect(raw).not.toContain('hash-123');
    expect(raw).not.toContain('acc-123');
    expect(raw).not.toContain('ref-123');
    expect(raw).not.toContain('sec-123');
    expect(raw).not.toContain('key-123');
    expect(raw).not.toContain('Bearer super-secret-jwt');
    expect(raw).not.toContain('secret-cookie');

    const parsed = JSON.parse(raw) as {
      password: string;
      token: string;
      user: Record<string, string>;
      req: { headers: Record<string, string> };
      res: { headers: Record<string, string> };
    };

    expect(parsed.password).toBe('[REDACTED]');
    expect(parsed.token).toBe('[REDACTED]');
    expect(parsed.user['passwordHash']).toBe('[REDACTED]');
    expect(parsed.user['accessToken']).toBe('[REDACTED]');
    expect(parsed.user['refreshToken']).toBe('[REDACTED]');
    expect(parsed.user['secret']).toBe('[REDACTED]');
    expect(parsed.user['apiKey']).toBe('[REDACTED]');
    expect(parsed.req.headers['authorization']).toBe('[REDACTED]');
    expect(parsed.req.headers['cookie']).toBe('[REDACTED]');
    expect(parsed.res.headers['set-cookie']).toBe('[REDACTED]');
  });

  it('enables pino-pretty transport only in development', () => {
    const originalNodeEnv = process.env['NODE_ENV'];
    try {
      process.env['NODE_ENV'] = 'development';
      resetEnvCache();
      const devOpts = buildLoggerOptions();
      expect(devOpts.transport).toMatchObject({ target: 'pino-pretty' });

      process.env['NODE_ENV'] = 'test';
      resetEnvCache();
      const testOpts = buildLoggerOptions();
      expect(testOpts.transport).toBeUndefined();
    } finally {
      if (originalNodeEnv === undefined) {
        delete process.env['NODE_ENV'];
      } else {
        process.env['NODE_ENV'] = originalNodeEnv;
      }
      resetEnvCache();
    }
  });
});
