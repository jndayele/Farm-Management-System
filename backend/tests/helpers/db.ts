import type { PrismaClient } from '@prisma/client';
import { disconnectDatabase, getPrisma } from '../../src/config/database.js';

export function getTestPrisma(): PrismaClient {
  return getPrisma();
}

export async function closeTestPrisma(): Promise<void> {
  await disconnectDatabase();
}

export async function resetDatabase(): Promise<void> {
  const prisma = getTestPrisma();

  const dbRows = await prisma.$queryRaw<{ db_name: string }[]>`
    SELECT current_database() AS db_name
  `;
  const dbName = dbRows[0]?.db_name;

  if (!dbName || !dbName.endsWith('_test')) {
    throw new Error(
      `Refusing to reset database "${dbName ?? 'unknown'}": database name must end with "_test".`,
    );
  }

  const tables = await prisma.$queryRaw<{ table_name: string }[]>`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_type = 'BASE TABLE'
      AND table_name <> '_prisma_migrations'
    ORDER BY table_name
  `;

  if (tables.length === 0) {
    return;
  }

  const quotedTables = tables.map((row) => `"${row.table_name.replaceAll('"', '""')}"`).join(', ');

  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${quotedTables} RESTART IDENTITY CASCADE`);
}
