import { Prisma } from '@prisma/client';
import { getPrisma } from '../config/database.js';
import { createLogger } from '../config/logger.js';
import type { AuditAction } from '../constants/auditActions.js';
import type { RequestContext } from '../utils/requestContext.js';

const auditLogger = createLogger('audit-service');

const REDACTED_VALUE = '[REDACTED]';
const CIRCULAR_VALUE = '[Circular]';
const MAX_PAYLOAD_BYTES = 20 * 1024;

const SENSITIVE_KEY_PARTS = [
  'password',
  'token',
  'secret',
  'apikey',
  'authorization',
  'cookie',
] as const;

export type AuditClient = {
  auditLog: {
    create(args: { data: Prisma.AuditLogUncheckedCreateInput }): Promise<unknown>;
  };
};

export interface AuditEntry {
  action: AuditAction;
  farmId?: string | null;
  userId?: string | null;
  entityType: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  metadata?: Record<string, unknown>;
  context?: RequestContext;
}

function isSensitiveKey(key: string): boolean {
  const lowerKey = key.toLowerCase();
  return SENSITIVE_KEY_PARTS.some((part) => lowerKey.includes(part));
}

function redactValue(value: unknown, ancestors: WeakSet<object>): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }

  if (value instanceof Date) {
    return new Date(value.getTime());
  }

  if (ancestors.has(value)) {
    return CIRCULAR_VALUE;
  }

  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item) => redactValue(item, ancestors));
    }

    const redacted: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      redacted[key] = isSensitiveKey(key) ? REDACTED_VALUE : redactValue(item, ancestors);
    }
    return redacted;
  } finally {
    ancestors.delete(value);
  }
}

export function redactSensitive(value: unknown): unknown {
  return redactValue(value, new WeakSet<object>());
}

function toJsonField(value: unknown): Prisma.InputJsonValue | typeof Prisma.JsonNull | undefined {
  if (value === undefined) {
    return undefined;
  }

  const serialized = JSON.stringify(redactSensitive(value));
  if (serialized === undefined) {
    return undefined;
  }

  const approxBytes = Buffer.byteLength(serialized, 'utf8');
  if (approxBytes >= MAX_PAYLOAD_BYTES) {
    return { truncated: true, approxBytes };
  }

  const parsed: unknown = JSON.parse(serialized);
  if (parsed === null) {
    return Prisma.JsonNull;
  }

  return parsed;
}

export async function recordAudit(entry: AuditEntry, client?: AuditClient): Promise<void> {
  const writer = client ?? getPrisma();
  const data: Prisma.AuditLogUncheckedCreateInput = {
    action: entry.action,
    farmId: entry.farmId ?? null,
    userId: entry.userId ?? null,
    entityType: entry.entityType,
    entityId: entry.entityId ?? null,
    ipAddress: entry.context?.ipAddress ?? null,
    userAgent: entry.context?.userAgent ?? null,
    requestId: entry.context?.requestId ?? null,
  };

  const before = toJsonField(entry.before);
  if (before !== undefined) {
    data.before = before;
  }

  const after = toJsonField(entry.after);
  if (after !== undefined) {
    data.after = after;
  }

  const metadata = toJsonField(entry.metadata);
  if (metadata !== undefined) {
    data.metadata = metadata;
  }

  await writer.auditLog.create({ data });
}

export async function recordAuditSafe(entry: AuditEntry, client?: AuditClient): Promise<void> {
  try {
    await recordAudit(entry, client);
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    auditLogger.error(
      {
        action: entry.action,
        entityType: entry.entityType,
        error: errorMessage,
      },
      'Failed to record audit log',
    );
  }
}
