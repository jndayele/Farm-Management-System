import { checkDatabaseHealth } from '../config/database.js';
import { isShuttingDown } from '../utils/gracefulShutdown.js';

export interface LivenessResult {
  status: 'ok';
  uptimeSeconds: number;
}

export interface ReadinessResult {
  status: 'ready' | 'not_ready';
  checks: {
    database: {
      ok: boolean;
      latencyMs: number;
    };
  };
}

export function getLiveness(): LivenessResult {
  return {
    status: 'ok',
    uptimeSeconds: Math.floor(process.uptime()),
  };
}

export async function getReadiness(): Promise<ReadinessResult> {
  if (isShuttingDown()) {
    return {
      status: 'not_ready',
      checks: {
        database: {
          ok: false,
          latencyMs: 0,
        },
      },
    };
  }

  const database = await checkDatabaseHealth();
  return {
    status: database.ok ? 'ready' : 'not_ready',
    checks: {
      database,
    },
  };
}
