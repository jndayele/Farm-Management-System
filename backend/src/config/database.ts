import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { getEnv } from './env.js';
import { createLogger } from './logger.js';

const prismaLogger = createLogger('prisma');

type GlobalWithPrisma = typeof globalThis & {
  __farmPrismaClient?: PrismaClient;
};

const globalForPrisma = globalThis as GlobalWithPrisma;

let prismaInstance: PrismaClient | undefined;

function createPrismaClient(): PrismaClient {
  const env = getEnv();
  const adapter = new PrismaPg({ connectionString: env.DATABASE_URL });

  const client = new PrismaClient({
    adapter,
    log: [
      { emit: 'event', level: 'error' },
      { emit: 'event', level: 'warn' },
    ],
  });

  client.$on('error', (event) => {
    prismaLogger.error({ target: event.target, timestamp: event.timestamp }, event.message);
  });

  client.$on('warn', (event) => {
    prismaLogger.warn({ target: event.target, timestamp: event.timestamp }, event.message);
  });

  return client;
}

export function getPrisma(): PrismaClient {
  const env = getEnv();

  if (env.NODE_ENV === 'development') {
    if (!globalForPrisma.__farmPrismaClient) {
      globalForPrisma.__farmPrismaClient = createPrismaClient();
    }
    prismaInstance = globalForPrisma.__farmPrismaClient;
    return prismaInstance;
  }

  if (!prismaInstance) {
    prismaInstance = createPrismaClient();
  }

  return prismaInstance;
}

export async function connectDatabase(): Promise<void> {
  const client = getPrisma();
  await client.$connect();
  prismaLogger.info('Database connected');
}

export async function disconnectDatabase(): Promise<void> {
  const client = prismaInstance ?? globalForPrisma.__farmPrismaClient;
  prismaInstance = undefined;
  globalForPrisma.__farmPrismaClient = undefined;

  if (!client) {
    return;
  }

  await client.$disconnect();
  prismaLogger.info('Database disconnected');
}

export async function checkDatabaseHealth(
  timeoutMs = 2000,
): Promise<{ ok: boolean; latencyMs: number }> {
  const start = performance.now();
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    const client = getPrisma();
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(new Error(`Database health check timed out after ${timeoutMs}ms`));
      }, timeoutMs);
    });

    await Promise.race([client.$queryRaw`SELECT 1`, timeoutPromise]);

    return {
      ok: true,
      latencyMs: Math.round(performance.now() - start),
    };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - start);
    prismaLogger.error({ err, latencyMs }, 'Database health check failed');
    return {
      ok: false,
      latencyMs,
    };
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}
