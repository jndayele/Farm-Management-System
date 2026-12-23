import { describe, expect, it } from 'vitest';
import { generateToken, safeEqual, sha256Hex } from '../../../src/utils/crypto.js';

describe('crypto helpers', () => {
  it('generates base64url tokens with the expected length and charset', () => {
    const token = generateToken();

    expect(token).toHaveLength(43);
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);

    const shorter = generateToken(16);
    expect(shorter).toHaveLength(22);
    expect(shorter).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it('generates distinct tokens on each call', () => {
    const first = generateToken();
    const second = generateToken();

    expect(first).not.toBe(second);
  });

  it('computes the known SHA-256 hex digest for "abc"', () => {
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('compares equal strings in constant time', () => {
    expect(safeEqual('same-token-value', 'same-token-value')).toBe(true);
    expect(safeEqual('same-token-value', 'different-token')).toBe(false);
    expect(safeEqual('short', 'much-longer-value')).toBe(false);
    expect(safeEqual('', '')).toBe(false);
    expect(safeEqual('non-empty', '')).toBe(false);
    expect(safeEqual('', 'non-empty')).toBe(false);
  });
});
