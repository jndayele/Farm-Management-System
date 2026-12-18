import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { standardErrorResponses, successResponseSchema } from '../../../src/docs/common.js';

describe('OpenAPI common docs helpers', () => {
  it('successResponseSchema wraps data schema in the success envelope', () => {
    const schema = successResponseSchema(z.object({ id: z.string() }));

    expect(schema.parse({ success: true, data: { id: 'abc' } })).toEqual({
      success: true,
      data: { id: 'abc' },
    });
    expect(schema.safeParse({ success: false, data: { id: 'abc' } }).success).toBe(false);
  });

  it('successResponseSchema supports paginated variant with PaginationMeta', () => {
    const schema = successResponseSchema(z.array(z.string()), { paginated: true });
    const parsed = schema.parse({
      success: true,
      data: ['item-1'],
      meta: {
        page: 1,
        limit: 20,
        total: 1,
        totalPages: 1,
        hasNext: false,
        hasPrev: false,
      },
    });

    expect(parsed.meta.total).toBe(1);
  });

  it('standardErrorResponses contains all 8 standard error status codes', () => {
    const expectedCodes = [400, 401, 403, 404, 409, 422, 429, 500] as const;

    expect(
      Object.keys(standardErrorResponses)
        .map(Number)
        .sort((a, b) => a - b),
    ).toEqual([...expectedCodes]);

    for (const code of expectedCodes) {
      expect(standardErrorResponses[code].content?.['application/json']).toBeDefined();
    }
  });
});
