import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { checkDatabaseHealthMock, isShuttingDownMock } = vi.hoisted(() => ({
  checkDatabaseHealthMock: vi.fn<() => Promise<{ ok: boolean; latencyMs: number }>>(),
  isShuttingDownMock: vi.fn<() => boolean>(),
}));

vi.mock('../../../src/config/database.js', () => ({
  checkDatabaseHealth: checkDatabaseHealthMock,
}));

vi.mock('../../../src/utils/gracefulShutdown.js', () => ({
  isShuttingDown: isShuttingDownMock,
}));

import { getLiveness, getReadiness } from '../../../src/services/health.service.js';

describe('health.service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isShuttingDownMock.mockReturnValue(false);
    checkDatabaseHealthMock.mockResolvedValue({ ok: true, latencyMs: 5 });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('getLiveness returns status ok and non-negative uptimeSeconds', () => {
    const result = getLiveness();
    expect(result.status).toBe('ok');
    expect(result.uptimeSeconds).toBeGreaterThanOrEqual(0);
  });

  it('getReadiness returns ready when DB is healthy', async () => {
    const result = await getReadiness();

    expect(result).toEqual({
      status: 'ready',
      checks: {
        database: { ok: true, latencyMs: 5 },
      },
    });
  });

  it('getReadiness returns not_ready when DB check fails', async () => {
    checkDatabaseHealthMock.mockResolvedValueOnce({ ok: false, latencyMs: 12 });

    const result = await getReadiness();

    expect(result).toEqual({
      status: 'not_ready',
      checks: {
        database: { ok: false, latencyMs: 12 },
      },
    });
  });

  it('getReadiness returns not_ready immediately when shutting down', async () => {
    isShuttingDownMock.mockReturnValue(true);

    const result = await getReadiness();

    expect(result).toEqual({
      status: 'not_ready',
      checks: {
        database: { ok: false, latencyMs: 0 },
      },
    });
    expect(checkDatabaseHealthMock).not.toHaveBeenCalled();
  });
});
