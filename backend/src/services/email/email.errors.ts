export class EmailDeliveryError extends Error {
  public readonly provider: string;
  public readonly status?: number;

  constructor(provider: string, message: string, status?: number) {
    super(message);
    this.name = 'EmailDeliveryError';
    this.provider = provider;
    this.status = status;
    Object.setPrototypeOf(this, new.target.prototype);
    Error.captureStackTrace?.(this, new.target);
  }
}
