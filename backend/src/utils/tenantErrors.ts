/**
 * Error raised when tenant-scoped Prisma client rules are violated.
 *
 * Messages include only the model and operation names plus a fixed reason. They
 * must never include tenant IDs, row IDs, or other caller-supplied values.
 */
export class TenantViolationError extends Error {
  public readonly model: string;
  public readonly operation: string;

  constructor(model: string, operation: string, reason: string) {
    super(`Tenant violation on ${model}.${operation}: ${reason}`);
    this.name = 'TenantViolationError';
    this.model = model;
    this.operation = operation;
    Object.setPrototypeOf(this, new.target.prototype);
    Error.captureStackTrace?.(this, new.target);
  }
}
