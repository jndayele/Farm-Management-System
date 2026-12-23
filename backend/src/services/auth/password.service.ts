import argon2 from 'argon2';
import { getEnv } from '../../config/env.js';
import { createLogger } from '../../config/logger.js';
import { generateToken } from '../../utils/crypto.js';

const passwordLogger = createLogger('password-service');

interface Argon2Params {
  memoryCost: number;
  timeCost: number;
  parallelism: number;
}

function currentParams(): Argon2Params {
  const env = getEnv();
  return {
    memoryCost: env.ARGON2_MEMORY_KIB,
    timeCost: env.ARGON2_TIME_COST,
    parallelism: env.ARGON2_PARALLELISM,
  };
}

export async function hashPassword(plain: string): Promise<string> {
  const params = currentParams();
  return argon2.hash(plain, {
    type: argon2.argon2id,
    memoryCost: params.memoryCost,
    timeCost: params.timeCost,
    parallelism: params.parallelism,
  });
}

export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    passwordLogger.warn('Password verification failed for malformed hash');
    return false;
  }
}

const ARGON2ID_HASH_REGEX = /^\$argon2id\$v=\d+\$m=(\d+),t=(\d+),p=(\d+)\$/;

export function needsRehash(hash: string): boolean {
  if (!hash.startsWith('$argon2id$')) {
    return true;
  }

  const match = ARGON2ID_HASH_REGEX.exec(hash);
  if (!match) {
    return true;
  }

  const memoryCostRaw = match[1];
  const timeCostRaw = match[2];
  const parallelismRaw = match[3];
  if (memoryCostRaw === undefined || timeCostRaw === undefined || parallelismRaw === undefined) {
    return true;
  }

  const params = currentParams();
  return (
    Number(memoryCostRaw) < params.memoryCost ||
    Number(timeCostRaw) < params.timeCost ||
    Number(parallelismRaw) < params.parallelism
  );
}

let dummyHashPromise: Promise<string> | null = null;

function getDummyHash(): Promise<string> {
  if (dummyHashPromise === null) {
    dummyHashPromise = hashPassword(generateToken(32));
  }
  return dummyHashPromise;
}

export async function verifyAgainstDummy(plain: string): Promise<boolean> {
  const dummyHash = await getDummyHash();
  await verifyPassword(dummyHash, plain);
  return false;
}
