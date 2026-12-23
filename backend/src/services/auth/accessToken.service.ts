import { randomUUID } from 'node:crypto';
import { UserRole } from '@prisma/client';
import { SignJWT, jwtVerify } from 'jose';
import { getEnv } from '../../config/env.js';
import { createLogger } from '../../config/logger.js';
import { JWT_AUDIENCE, JWT_ISSUER } from '../../constants/security.js';
import { UnauthorizedError } from '../../utils/errors.js';

const accessTokenLogger = createLogger('access-token-service');

const ACCESS_TOKEN_TYPE = 'access';
const ALGORITHM = 'HS256';
const GENERIC_ERROR_MESSAGE = 'Invalid or expired session';

const VALID_ROLES = new Set<string>(Object.values(UserRole));

export interface SignAccessTokenInput {
  userId: string;
  farmId: string;
  role: UserRole;
  sessionId: string;
}

export interface VerifiedAccessToken {
  userId: string;
  farmId: string;
  role: UserRole;
  sessionId: string;
}

function getAccessTokenSecret(): Uint8Array {
  return new TextEncoder().encode(getEnv().JWT_ACCESS_SECRET);
}

export async function signAccessToken(input: SignAccessTokenInput): Promise<string> {
  const env = getEnv();

  return new SignJWT({
    fid: input.farmId,
    role: input.role,
    sid: input.sessionId,
    typ: ACCESS_TOKEN_TYPE,
  })
    .setProtectedHeader({ alg: ALGORITHM })
    .setSubject(input.userId)
    .setIssuer(JWT_ISSUER)
    .setAudience(JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${env.ACCESS_TOKEN_TTL_MINUTES}m`)
    .setJti(randomUUID())
    .sign(getAccessTokenSecret());
}

function invalidToken(reason: string): UnauthorizedError {
  accessTokenLogger.debug({ reason }, 'Access token verification failed');
  return new UnauthorizedError(GENERIC_ERROR_MESSAGE);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

export async function verifyAccessToken(token: string): Promise<VerifiedAccessToken> {
  try {
    const { payload } = await jwtVerify(token, getAccessTokenSecret(), {
      algorithms: [ALGORITHM],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      clockTolerance: 5,
    });

    if (payload.typ !== ACCESS_TOKEN_TYPE) {
      throw invalidToken('Unexpected token type');
    }

    if (
      !isNonEmptyString(payload.sub) ||
      !isNonEmptyString(payload.fid) ||
      !isNonEmptyString(payload.sid) ||
      !isNonEmptyString(payload.jti)
    ) {
      throw invalidToken('Missing required claims');
    }

    if (!isNonEmptyString(payload.role) || !VALID_ROLES.has(payload.role)) {
      throw invalidToken('Invalid role claim');
    }

    return {
      userId: payload.sub,
      farmId: payload.fid,
      role: payload.role as UserRole,
      sessionId: payload.sid,
    };
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      throw error;
    }

    const reason = error instanceof Error ? error.message : 'Unknown verification error';
    throw invalidToken(reason);
  }
}
