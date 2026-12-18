import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  checkDatabaseHealth,
  connectDatabase,
  disconnectDatabase,
} from '../../src/config/database.js';

describe('database config (integration)', () => {
  beforeAll(async () => {
    await connectDatabase();
  });

  afterAll(async () => {
    await disconnectDatabase();
  });

  it('connects and passes checkDatabaseHealth against farm_test', async () => {
    const health = await checkDatabaseHealth();

    expect(health.ok).toBe(true);
    expect(health.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('disconnects cleanly and can reconnect', async () => {
    await expect(disconnectDatabase()).resolves.toBeUndefined();
    await expect(connectDatabase()).resolves.toBeUndefined();

    const health = await checkDatabaseHealth();
    expect(health.ok).toBe(true);
  });
});
