import SwaggerParser from '@apidevtools/swagger-parser';
import { describe, expect, it } from 'vitest';
import { generateOpenApiDocument } from '../../../src/config/openapi.js';
import { COOKIE_NAMES } from '../../../src/constants/auth.js';

describe('OpenAPI document generation', () => {
  it('generates a valid OpenAPI 3.1 document with expected paths and components', async () => {
    const doc = generateOpenApiDocument();

    expect(doc.openapi.startsWith('3.1')).toBe(true);
    expect(doc.paths).toHaveProperty('/health');
    expect(doc.paths).toHaveProperty('/ready');
    expect(doc.paths).toHaveProperty('/api/v1');

    const cookieAuth = doc.components?.securitySchemes?.['cookieAuth'];
    expect(cookieAuth).toMatchObject({
      type: 'apiKey',
      in: 'cookie',
      name: COOKIE_NAMES.ACCESS,
    });

    expect(doc.components?.schemas).toHaveProperty('ErrorResponse');
    expect(doc.components?.schemas).toHaveProperty('PaginationMeta');

    // Deep-clone because swagger-parser mutates/dereferences the object in place
    const cloned = structuredClone(doc) as unknown as Parameters<typeof SwaggerParser.validate>[0];
    const validated = await SwaggerParser.validate(cloned);
    expect(validated.info.title).toBe('Farm Management System API');
  });

  it('caches the generated OpenAPI document', () => {
    const first = generateOpenApiDocument();
    const second = generateOpenApiDocument();
    expect(first).toBe(second);
  });
});
