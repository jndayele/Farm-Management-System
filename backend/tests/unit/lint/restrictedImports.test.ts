import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { beforeAll, describe, expect, it } from 'vitest';

const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const RESTRICTED_MESSAGE =
  'Use tenantDb(farmId) for tenant data. getPrisma() is allowed only for pre-authentication lookups and infrastructure';

describe('restricted config/database.js imports', () => {
  let eslint: ESLint;

  beforeAll(() => {
    eslint = new ESLint({
      cwd: backendRoot,
      overrideConfig: {
        languageOptions: {
          parserOptions: {
            projectService: {
              allowDefaultProject: [
                'src/services/example.service.ts',
                'src/services/auth/example.ts',
              ],
            },
          },
        },
      },
    });
  });

  it('reports no-restricted-imports for a service importing config/database.js', async () => {
    const code = [
      "import { getPrisma } from '../config/database.js';",
      '',
      'export function example(): unknown {',
      '  return getPrisma();',
      '}',
      '',
    ].join('\n');

    const [result] = await eslint.lintText(code, {
      filePath: path.join(backendRoot, 'src/services/example.service.ts'),
    });

    const reports = (result?.messages ?? []).filter(
      (message) => message.ruleId === 'no-restricted-imports',
    );
    expect(reports).toHaveLength(1);
    expect(reports[0]?.message).toContain(RESTRICTED_MESSAGE);
  });

  it('allows an exempt auth service to import config/database.js', async () => {
    const code = [
      "import { getPrisma } from '../../config/database.js';",
      '',
      'export function example(): unknown {',
      '  return getPrisma();',
      '}',
      '',
    ].join('\n');

    const [result] = await eslint.lintText(code, {
      filePath: path.join(backendRoot, 'src/services/auth/example.ts'),
    });

    const reports = (result?.messages ?? []).filter(
      (message) => message.ruleId === 'no-restricted-imports',
    );
    expect(reports).toHaveLength(0);
  });
});
