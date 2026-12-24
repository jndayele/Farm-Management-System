import { readFileSync } from 'node:fs';
import { OpenApiGeneratorV31 } from '@asteasolutions/zod-to-openapi';
import '../docs/common.js';
import '../docs/auth.docs.js';
import '../docs/health.docs.js';
import { openApiRegistry } from '../docs/registry.js';
import { getEnv } from './env.js';

interface PackageJson {
  version?: string;
}

const packageJsonUrl = new URL('../../package.json', import.meta.url);
const parsedPackage = JSON.parse(readFileSync(packageJsonUrl, 'utf8')) as PackageJson;
const APP_VERSION = parsedPackage.version ?? '0.0.0';

export type OpenApiDocument = ReturnType<OpenApiGeneratorV31['generateDocument']>;

let cachedDocument: OpenApiDocument | null = null;

export function generateOpenApiDocument(): OpenApiDocument {
  if (cachedDocument !== null) {
    return cachedDocument;
  }

  const env = getEnv();
  const generator = new OpenApiGeneratorV31(openApiRegistry.definitions);

  cachedDocument = generator.generateDocument({
    openapi: '3.1.0',
    info: {
      title: 'Farm Management System API',
      version: APP_VERSION,
      description:
        'Multi-tenant Farm Management System REST API. All monetary amounts default to Ghana Cedis (GH₵ / GHS). Protected endpoints use HTTP-only cookie-based JWT authentication (`cookieAuth`). All responses follow the standard envelope: `{ success: true, data, meta? }` on success and `{ success: false, error: { code, message, details?, requestId } }` on error.',
    },
    servers: [{ url: env.APP_URL }],
    tags: [
      { name: 'System', description: 'Liveness, readiness, and API metadata endpoints' },
      { name: 'Auth', description: 'Authentication, registration, and session endpoints' },
    ],
  });

  return cachedDocument;
}
