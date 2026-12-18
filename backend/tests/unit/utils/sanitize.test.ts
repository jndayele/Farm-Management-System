import { describe, expect, it } from 'vitest';
import { hasForbiddenKeys, stripControlChars } from '../../../src/utils/sanitize.js';

describe('sanitize helpers', () => {
  it('removes ASCII control chars and null bytes while preserving tab and newline', () => {
    const input = 'hello\x00world\x07!\tindented\nline2\x1b[31m\x7f';
    expect(stripControlChars(input)).toBe('helloworld!\tindented\nline2[31m');
  });

  it('detects top-level and nested forbidden keys', () => {
    const withProto = JSON.parse('{"__proto__":{"polluted":true}}') as unknown;
    const withNestedConstructor = {
      user: {
        profile: {
          constructor: { prototype: { admin: true } },
        },
      },
    };
    const withArrayPrototype = {
      items: [{ ok: true }, { prototype: {} }],
    };

    expect(hasForbiddenKeys(withProto)).toBe(true);
    expect(hasForbiddenKeys(withNestedConstructor)).toBe(true);
    expect(hasForbiddenKeys(withArrayPrototype)).toBe(true);
  });

  it('returns false for safe objects, primitives, and circular structures', () => {
    expect(hasForbiddenKeys(null)).toBe(false);
    expect(hasForbiddenKeys('safe')).toBe(false);
    expect(hasForbiddenKeys({ name: 'Plot A', tags: ['organic', 'irrigated'] })).toBe(false);

    const circular: Record<string, unknown> = { name: 'loop' };
    circular['self'] = circular;
    expect(hasForbiddenKeys(circular)).toBe(false);
  });
});
