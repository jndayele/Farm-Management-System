import argon2 from 'argon2';
import { describe, expect, it } from 'vitest';
import {
  hashPassword,
  needsRehash,
  verifyAgainstDummy,
  verifyPassword,
} from '../../../../src/services/auth/password.service.js';

describe('password.service', () => {
  it('hashes passwords with Argon2id', async () => {
    const hash = await hashPassword('CorrectHorse42');
    expect(hash.startsWith('$argon2id$')).toBe(true);
  });

  it('verifies the correct password and rejects a wrong one', async () => {
    const hash = await hashPassword('CorrectHorse42');

    expect(await verifyPassword(hash, 'CorrectHorse42')).toBe(true);
    expect(await verifyPassword(hash, 'WrongHorse42')).toBe(false);
  });

  it('produces different hashes for the same password', async () => {
    const first = await hashPassword('CorrectHorse42');
    const second = await hashPassword('CorrectHorse42');

    expect(first).not.toBe(second);
  });

  it('returns false without throwing for malformed hashes', async () => {
    await expect(verifyPassword('not-a-valid-hash', 'CorrectHorse42')).resolves.toBe(false);
    await expect(verifyPassword('$argon2id$malformed', 'CorrectHorse42')).resolves.toBe(false);
    await expect(verifyPassword('', 'CorrectHorse42')).resolves.toBe(false);
  });

  it('reports fresh hashes as not needing rehash', async () => {
    const hash = await hashPassword('CorrectHorse42');
    expect(needsRehash(hash)).toBe(false);
  });

  it('reports bcrypt-looking strings and non-argon2id hashes as needing rehash', async () => {
    expect(needsRehash('$2b$10$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ01234')).toBe(true);

    const argon2iHash = await argon2.hash('CorrectHorse42', {
      type: argon2.argon2i,
      memoryCost: 4096,
      timeCost: 1,
      parallelism: 1,
    });
    expect(needsRehash(argon2iHash)).toBe(true);
  });

  it('reports hashes created with weaker parameters as needing rehash', async () => {
    const weakerHash = await argon2.hash('CorrectHorse42', {
      type: argon2.argon2id,
      memoryCost: 1024,
      timeCost: 1,
      parallelism: 1,
    });

    expect(needsRehash(weakerHash)).toBe(true);
    expect(needsRehash('$argon2id$v=19$m=notanumber,t=1,p=1$c2FsdA$aGFzaA')).toBe(true);
  });

  it('verifyAgainstDummy always returns false and takes comparable time to a real verify', async () => {
    const hash = await hashPassword('CorrectHorse42');

    // Warm up the lazily created cached dummy hash before timing.
    expect(await verifyAgainstDummy('warmup-password')).toBe(false);

    let realTotalMs = 0;
    for (let i = 0; i < 3; i += 1) {
      const start = performance.now();
      await verifyPassword(hash, 'CorrectHorse42');
      realTotalMs += performance.now() - start;
    }

    let dummyTotalMs = 0;
    for (let i = 0; i < 3; i += 1) {
      const start = performance.now();
      const result = await verifyAgainstDummy('CorrectHorse42');
      dummyTotalMs += performance.now() - start;
      expect(result).toBe(false);
    }

    expect(dummyTotalMs).toBeGreaterThanOrEqual(realTotalMs * 0.5);
  });
});
