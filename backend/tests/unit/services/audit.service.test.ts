import type { Prisma } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getPrisma: vi.fn(),
  error: vi.fn(),
}));

vi.mock('../../../src/config/database.js', () => ({
  getPrisma: mocks.getPrisma,
}));

vi.mock('../../../src/config/logger.js', () => ({
  createLogger: () => ({ error: mocks.error }),
}));

import { AUDIT_ACTIONS } from '../../../src/constants/auditActions.js';
import {
  recordAudit,
  recordAuditSafe,
  redactSensitive,
} from '../../../src/services/audit.service.js';

describe('audit.service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('redacts nested sensitive keys, arrays, mixed-case keys, and preserves dates and null', () => {
    const createdAt = new Date('2026-01-02T03:04:05.000Z');
    const input = {
      username: 'alice',
      Password: 'plain-password',
      nested: {
        refreshToken: 'raw-token',
        safe: 'kept',
        list: [{ apiKey: 'key-1' }, { value: 42 }],
        headers: {
          Authorization: 'Bearer abc',
          Cookie: 'session=1',
          'X-Trace': 'trace-1',
        },
      },
      createdAt,
      emptyValue: null,
      secretary: 'contains secret in the key name',
    };

    const result = redactSensitive(input) as Record<string, unknown>;

    expect(result).toEqual({
      username: 'alice',
      Password: '[REDACTED]',
      nested: {
        refreshToken: '[REDACTED]',
        safe: 'kept',
        list: [{ apiKey: '[REDACTED]' }, { value: 42 }],
        headers: {
          Authorization: '[REDACTED]',
          Cookie: '[REDACTED]',
          'X-Trace': 'trace-1',
        },
      },
      createdAt: expect.any(Date) as Date,
      emptyValue: null,
      secretary: '[REDACTED]',
    });
    expect(result.createdAt).not.toBe(createdAt);
    expect((result.createdAt as Date).toISOString()).toBe(createdAt.toISOString());
    expect(input.Password).toBe('plain-password');
    expect(input.nested.refreshToken).toBe('raw-token');
  });

  it('handles circular references safely', () => {
    const node: Record<string, unknown> = { name: 'root', token: 'secret-token' };
    node.self = node;
    node.children = [node];

    const result = redactSensitive(node) as Record<string, unknown>;

    expect(result.name).toBe('root');
    expect(result.token).toBe('[REDACTED]');
    expect(result.self).toBe('[Circular]');
    expect(result.children).toEqual(['[Circular]']);
  });

  it('redacts every field and serializes dates when recording audit', async () => {
    const create = vi.fn().mockResolvedValue({});
    const client = { auditLog: { create } };
    const changedAt = new Date('2026-02-03T04:05:06.000Z');

    await recordAudit(
      {
        action: AUDIT_ACTIONS.PASSWORD_CHANGED,
        farmId: 'farm-id',
        userId: 'user-id',
        entityType: 'user',
        entityId: 'entity-id',
        before: { passwordHash: 'old-hash', name: 'Alice' },
        after: { password: 'new-password', name: 'Alice', changedAt },
        metadata: {
          token: 'raw-token',
          reason: 'user_requested',
          when: changedAt,
        },
        context: {
          ipAddress: '127.0.0.1',
          userAgent: 'test-agent',
          requestId: 'req-1',
        },
      },
      client,
    );

    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith({
      data: {
        action: 'PASSWORD_CHANGED',
        farmId: 'farm-id',
        userId: 'user-id',
        entityType: 'user',
        entityId: 'entity-id',
        before: { passwordHash: '[REDACTED]', name: 'Alice' },
        after: { password: '[REDACTED]', name: 'Alice', changedAt: changedAt.toISOString() },
        metadata: {
          token: '[REDACTED]',
          reason: 'user_requested',
          when: changedAt.toISOString(),
        },
        ipAddress: '127.0.0.1',
        userAgent: 'test-agent',
        requestId: 'req-1',
      },
    });
  });

  it('records a pre-farm event with null ids and default client', async () => {
    const create = vi.fn().mockResolvedValue({});
    mocks.getPrisma.mockReturnValue({ auditLog: { create } });

    await recordAudit({
      action: AUDIT_ACTIONS.FARM_REGISTERED,
      entityType: 'farm',
    });

    expect(mocks.getPrisma).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith({
      data: {
        action: 'FARM_REGISTERED',
        farmId: null,
        userId: null,
        entityType: 'farm',
        entityId: null,
        ipAddress: null,
        userAgent: null,
        requestId: null,
      },
    });
  });

  it('replaces oversize payloads with a truncated marker object', async () => {
    const create =
      vi.fn<(args: { data: Prisma.AuditLogUncheckedCreateInput }) => Promise<unknown>>();
    create.mockResolvedValue({});
    const client = { auditLog: { create } };
    const huge = 'x'.repeat(21 * 1024);

    await recordAudit(
      {
        action: AUDIT_ACTIONS.INVITATION_CREATED,
        entityType: 'invitation',
        before: { huge },
        after: { huge },
        metadata: { huge },
      },
      client,
    );

    const data = create.mock.calls[0]?.[0].data;
    expect(data).toBeDefined();
    for (const field of ['before', 'after', 'metadata'] as const) {
      const marker = data?.[field] as { truncated: boolean; approxBytes: number } | undefined;
      expect(marker?.truncated).toBe(true);
      expect(marker?.approxBytes).toBeGreaterThan(20 * 1024);
    }
  });

  it('propagates failures from recordAudit', async () => {
    const create = vi.fn().mockRejectedValue(new Error('insert failed'));

    await expect(
      recordAudit(
        {
          action: AUDIT_ACTIONS.LOGIN_FAILED,
          entityType: 'user',
        },
        { auditLog: { create } },
      ),
    ).rejects.toThrow('insert failed');
  });

  it('recordAuditSafe swallows failures and logs without payload values', async () => {
    const create = vi.fn().mockRejectedValue(new Error('insert failed'));
    const secretPayload = 'super-secret-payload-value';

    await expect(
      recordAuditSafe(
        {
          action: AUDIT_ACTIONS.LOGIN_FAILED,
          entityType: 'user',
          before: { password: secretPayload },
          metadata: { token: secretPayload },
        },
        { auditLog: { create } },
      ),
    ).resolves.toBeUndefined();

    expect(mocks.error).toHaveBeenCalledTimes(1);
    const [logFields, logMessage] = mocks.error.mock.calls[0] as [unknown, string];
    expect(logMessage).toBe('Failed to record audit log');
    expect(logFields).toMatchObject({
      action: 'LOGIN_FAILED',
      entityType: 'user',
      error: 'insert failed',
    });
    expect(JSON.stringify(logFields)).not.toContain(secretPayload);
  });

  it('recordAuditSafe delegates success without logging', async () => {
    const create = vi.fn().mockResolvedValue({});

    await recordAuditSafe(
      {
        action: AUDIT_ACTIONS.LOGOUT,
        entityType: 'user',
      },
      { auditLog: { create } },
    );

    expect(create).toHaveBeenCalledTimes(1);
    expect(mocks.error).not.toHaveBeenCalled();
  });
});
