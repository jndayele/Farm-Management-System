import { beforeEach, describe, expect, it, vi } from 'vitest';

const { queryRawMock, executeRawUnsafeMock } = vi.hoisted(() => ({
  queryRawMock: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  executeRawUnsafeMock: vi.fn<(...args: unknown[]) => Promise<number>>(),
}));

vi.mock('../../../src/config/database.js', () => ({
  getPrisma: () => ({
    $queryRaw: queryRawMock,
    $executeRawUnsafe: executeRawUnsafeMock,
  }),
  disconnectDatabase: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
}));

import { resetDatabase } from '../../../tests/helpers/db.js';

describe('resetDatabase (unit)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('refuses to run when the connected database name does not end with "_test"', async () => {
    queryRawMock.mockResolvedValueOnce([{ db_name: 'farm_dev' }]);

    await expect(resetDatabase()).rejects.toThrow(/must end with "_test"/i);
    expect(queryRawMock).toHaveBeenCalledTimes(1);
    expect(executeRawUnsafeMock).not.toHaveBeenCalled();
  });

  it('refuses to run when the connected database name is missing', async () => {
    queryRawMock.mockResolvedValueOnce([]);

    await expect(resetDatabase()).rejects.toThrow(/must end with "_test"/i);
    expect(queryRawMock).toHaveBeenCalledTimes(1);
    expect(executeRawUnsafeMock).not.toHaveBeenCalled();
  });
});
