import { UserRole } from '@prisma/client';
import { SignJWT, decodeJwt, decodeProtectedHeader } from 'jose';
import { describe, expect, it } from 'vitest';
import { getEnv } from '../../../../src/config/env.js';
import { JWT_AUDIENCE, JWT_ISSUER } from '../../../../src/constants/security.js';
import {
  signAccessToken,
  verifyAccessToken,
} from '../../../../src/services/auth/accessToken.service.js';
import { UnauthorizedError } from '../../../../src/utils/errors.js';

const GENERIC_MESSAGE = 'Invalid or expired session';

function secretKey(): Uint8Array {
  return new TextEncoder().encode(getEnv().JWT_ACCESS_SECRET);
}

function basePayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const now = Math.floor(Date.now() / 1000);

  return {
    sub: 'user-1',
    fid: 'farm-1',
    role: UserRole.OWNER,
    sid: 'session-1',
    typ: 'access',
    iss: JWT_ISSUER,
    aud: JWT_AUDIENCE,
    iat: now,
    exp: now + 900,
    jti: 'jti-1',
    ...overrides,
  };
}

async function forgeToken(
  payload: Record<string, unknown>,
  options: { alg?: string; secret?: Uint8Array } = {},
): Promise<string> {
  const alg = options.alg ?? 'HS256';
  return new SignJWT(payload).setProtectedHeader({ alg }).sign(options.secret ?? secretKey());
}

async function expectUnauthorized(promise: Promise<unknown>): Promise<void> {
  const error: unknown = await promise.then(
    () => null,
    (reason: unknown) => reason,
  );

  expect(error).toBeInstanceOf(UnauthorizedError);
  expect((error as Error).message).toBe(GENERIC_MESSAGE);
}

describe('accessToken.service', () => {
  it('signs and verifies a round trip with the expected claims and header', async () => {
    const token = await signAccessToken({
      userId: 'user-1',
      farmId: 'farm-1',
      role: UserRole.MANAGER,
      sessionId: 'session-1',
    });

    const header = decodeProtectedHeader(token);
    expect(header.alg).toBe('HS256');

    const payload = decodeJwt(token);
    expect(payload.sub).toBe('user-1');
    expect(payload.fid).toBe('farm-1');
    expect(payload.role).toBe(UserRole.MANAGER);
    expect(payload.sid).toBe('session-1');
    expect(payload.typ).toBe('access');
    expect(payload.iss).toBe(JWT_ISSUER);
    expect(payload.aud).toBe(JWT_AUDIENCE);
    expect(typeof payload.iat).toBe('number');
    expect(typeof payload.exp).toBe('number');
    expect(typeof payload.jti).toBe('string');
    expect(payload.jti).not.toBe('');
    expect((payload.exp ?? 0) - (payload.iat ?? 0)).toBe(getEnv().ACCESS_TOKEN_TTL_MINUTES * 60);

    await expect(verifyAccessToken(token)).resolves.toEqual({
      userId: 'user-1',
      farmId: 'farm-1',
      role: UserRole.MANAGER,
      sessionId: 'session-1',
    });
  });

  it('uses a fresh jti for each signed token', async () => {
    const input = {
      userId: 'user-1',
      farmId: 'farm-1',
      role: UserRole.WORKER,
      sessionId: 'session-1',
    };

    const first = decodeJwt(await signAccessToken(input));
    const second = decodeJwt(await signAccessToken(input));

    expect(first.jti).not.toBe(second.jti);
  });

  it('rejects expired tokens', async () => {
    const now = Math.floor(Date.now() / 1000);
    const token = await forgeToken(basePayload({ iat: now - 1200, exp: now - 120 }));

    await expectUnauthorized(verifyAccessToken(token));
  });

  it('rejects tokens signed with the wrong secret', async () => {
    const wrongSecret = new TextEncoder().encode('wrong-secret-key-at-least-32-characters-long');
    const token = await forgeToken(basePayload(), { secret: wrongSecret });

    await expectUnauthorized(verifyAccessToken(token));
  });

  it('rejects tokens with a tampered payload', async () => {
    const token = await signAccessToken({
      userId: 'user-1',
      farmId: 'farm-1',
      role: UserRole.WORKER,
      sessionId: 'session-1',
    });
    const [header, payload, signature] = token.split('.');
    const decoded = JSON.parse(Buffer.from(payload ?? '', 'base64url').toString('utf8')) as Record<
      string,
      unknown
    >;
    decoded.role = UserRole.OWNER;
    const tamperedPayload = Buffer.from(JSON.stringify(decoded)).toString('base64url');
    const tamperedToken = `${header ?? ''}.${tamperedPayload}.${signature ?? ''}`;

    await expectUnauthorized(verifyAccessToken(tamperedToken));
  });

  it('rejects an unsigned "alg: none" token', async () => {
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(JSON.stringify(basePayload())).toString('base64url');

    await expectUnauthorized(verifyAccessToken(`${header}.${payload}.`));
  });

  it('rejects HS512 tokens', async () => {
    const longSecret = new TextEncoder().encode('h'.repeat(80));
    const token = await forgeToken(basePayload(), { alg: 'HS512', secret: longSecret });

    expect(decodeProtectedHeader(token).alg).toBe('HS512');
    await expectUnauthorized(verifyAccessToken(token));
  });

  it('rejects tokens with the wrong issuer', async () => {
    const token = await forgeToken(basePayload({ iss: 'another-api' }));

    await expectUnauthorized(verifyAccessToken(token));
  });

  it('rejects tokens with the wrong audience', async () => {
    const token = await forgeToken(basePayload({ aud: 'another-app' }));

    await expectUnauthorized(verifyAccessToken(token));
  });

  it('rejects tokens with the wrong typ claim', async () => {
    const token = await forgeToken(basePayload({ typ: 'refresh' }));

    await expectUnauthorized(verifyAccessToken(token));
  });

  it('rejects tokens missing the sid claim', async () => {
    const payload = basePayload();
    delete payload['sid'];
    const token = await forgeToken(payload);

    await expectUnauthorized(verifyAccessToken(token));
  });

  it('rejects tokens missing other required claims', async () => {
    for (const claim of ['sub', 'fid', 'role', 'jti']) {
      const payload = basePayload();
      delete payload[claim];
      const token = await forgeToken(payload);
      await expectUnauthorized(verifyAccessToken(token));
    }
  });

  it('rejects tokens with a role outside the UserRole enum', async () => {
    const token = await forgeToken(basePayload({ role: 'SUPERADMIN' }));

    await expectUnauthorized(verifyAccessToken(token));
  });

  it('rejects malformed tokens', async () => {
    await expectUnauthorized(verifyAccessToken('not-a-jwt'));
  });
});
