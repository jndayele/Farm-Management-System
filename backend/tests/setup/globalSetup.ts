import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import pg from 'pg';
import { TEST_DATABASE_URL } from './testConfig.js';

const require = createRequire(import.meta.url);

async function isDatabaseReachable(connectionString: string): Promise<boolean> {
  const client = new pg.Client({
    connectionString,
    connectionTimeoutMillis: 2000,
  });

  try {
    await client.connect();
    await client.query('SELECT 1');
    return true;
  } catch {
    return false;
  } finally {
    await client.end().catch(() => undefined);
  }
}

export async function setup(): Promise<void> {
  const reachable = await isDatabaseReachable(TEST_DATABASE_URL);

  if (!reachable) {
    process.stderr.write(
      `[vitest globalSetup] Warning: test database is not reachable (${TEST_DATABASE_URL}); skipping prisma migrate deploy.\n`,
    );
    return;
  }

  const prismaCliPath = require.resolve('prisma/build/index.js');

  try {
    execFileSync(process.execPath, [prismaCliPath, 'migrate', 'deploy'], {
      env: {
        ...process.env,
        DATABASE_URL: TEST_DATABASE_URL,
      },
      stdio: 'pipe',
      encoding: 'utf8',
    });
  } catch (error) {
    const details = error as { stdout?: string; stderr?: string; message?: string };
    const output = [details.stdout, details.stderr].filter(Boolean).join('\n').trim();
    throw new Error(
      `Failed to run prisma migrate deploy against test database.${output ? `\n${output}` : ''}`,
      { cause: error },
    );
  }
}
