import SwaggerParser from '@apidevtools/swagger-parser';
import { describe, expect, it } from 'vitest';
import { generateOpenApiDocument } from '../../../src/config/openapi.js';

describe('Auth OpenAPI documentation', () => {
  it('validates the generated document and includes all four auth endpoints', async () => {
    const doc = generateOpenApiDocument();
    const cloned = structuredClone(doc) as unknown as Parameters<typeof SwaggerParser.validate>[0];
    const validated = await SwaggerParser.validate(cloned);

    expect(validated.paths).toHaveProperty('/api/v1/auth/register');
    expect(validated.paths).toHaveProperty('/api/v1/auth/login');
    expect(validated.paths).toHaveProperty('/api/v1/auth/me');
    expect(validated.paths).toHaveProperty('/api/v1/auth/logout');

    const registerOp = doc.paths?.['/api/v1/auth/register']?.post;
    const loginOp = doc.paths?.['/api/v1/auth/login']?.post;
    const meOp = doc.paths?.['/api/v1/auth/me']?.get;
    const logoutOp = doc.paths?.['/api/v1/auth/logout']?.post;

    expect(registerOp?.tags).toContain('Auth');
    expect(loginOp?.tags).toContain('Auth');
    expect(meOp?.tags).toContain('Auth');
    expect(logoutOp?.tags).toContain('Auth');

    expect(meOp?.security).toEqual([{ cookieAuth: [] }]);
    expect(loginOp?.responses).toHaveProperty('429');
    expect(registerOp?.responses).toHaveProperty('409');
    expect(logoutOp?.responses).toHaveProperty('204');
    expect(doc.tags?.some((tag) => tag.name === 'Auth')).toBe(true);
  });
});
