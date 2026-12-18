import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  connectMock,
  disconnectMock,
  queryRawMock,
  onMock,
  prismaClientConstructorMock,
  prismaPgConstructorMock,
} = vi.hoisted(() => {
  const connect = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const disconnect = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const queryRaw = vi.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValue([{ 1: 1 }]);
  const on = vi.fn();

  const prismaClientConstructor = vi.fn().mockImplementation(function (this: unknown) {
    return {
      $connect: connect,
      $disconnect: disconnect,
      $queryRaw: queryRaw,
      $on: on,
    };
  });

  const prismaPgConstructor = vi.fn().mockImplementation(function (this: unknown) {
    return { provider: 'postgres' };
  });

  return {
    connectMock: connect,
    disconnectMock: disconnect,
    queryRawMock: queryRaw,
    onMock: on,
    prismaClientConstructorMock: prismaClientConstructor,
    prismaPgConstructorMock: prismaPgConstructor,
  };
});

vi.mock('@prisma/client', () => ({
  PrismaClient: prismaClientConstructorMock,
}));

vi.mock('@prisma/adapter-pg', () => ({
  PrismaPg: prismaPgConstructorMock,
}));

import {
  checkDatabaseHealth,
  connectDatabase,
  disconnectDatabase,
  getPrisma,
} from '../../../src/config/database.js';

describe('database config (unit)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    connectMock.mockResolvedValue(undefined);
    disconnectMock.mockResolvedValue(undefined);
    queryRawMock.mockResolvedValue([{ 1: 1 }]);
  });

  afterEach(async () => {
    await disconnectDatabase();
  });

  it('getPrisma returns the same singleton instance twice', () => {
    const first = getPrisma();
    const second = getPrisma();

    expect(first).toBe(second);
    expect(prismaClientConstructorMock).toHaveBeenCalledTimes(1);
    expect(prismaPgConstructorMock).toHaveBeenCalledTimes(1);
    expect(onMock).toHaveBeenCalledWith('error', expect.any(Function));
    expect(onMock).toHaveBeenCalledWith('warn', expect.any(Function));
  });

  it('connectDatabase connects the Prisma client', async () => {
    await connectDatabase();

    expect(connectMock).toHaveBeenCalledTimes(1);
  });

  it('disconnectDatabase twice does not throw and resets the singleton', async () => {
    const first = getPrisma();

    await expect(disconnectDatabase()).resolves.toBeUndefined();
    await expect(disconnectDatabase()).resolves.toBeUndefined();
    expect(disconnectMock).toHaveBeenCalledTimes(1);

    const second = getPrisma();
    expect(second).not.toBe(first);
    expect(prismaClientConstructorMock).toHaveBeenCalledTimes(2);
  });

  it('checkDatabaseHealth returns ok true with non-negative latency on success', async () => {
    const result = await checkDatabaseHealth();

    expect(result.ok).toBe(true);
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
    expect(queryRawMock).toHaveBeenCalledTimes(1);
  });

  it('checkDatabaseHealth returns ok false and does not throw on a query error', async () => {
    queryRawMock.mockRejectedValueOnce(new Error('connection refused'));

    const result = await checkDatabaseHealth();

    expect(result.ok).toBe(false);
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('checkDatabaseHealth returns ok false on timeout', async () => {
    queryRawMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          setTimeout(resolve, 200);
        }),
    );

    const result = await checkDatabaseHealth(20);

    expect(result.ok).toBe(false);
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
  });
});
