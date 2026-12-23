import { EmailDeliveryError } from '../email.errors.js';
import type { EmailAddress, EmailMessage, EmailProvider } from '../email.types.js';

const RESEND_API_URL = 'https://api.resend.com/emails';
const REQUEST_TIMEOUT_MS = 10_000;
const RETRY_DELAYS_MS: readonly number[] = [250, 750];
const MAX_ATTEMPTS = RETRY_DELAYS_MS.length + 1;

export interface ResendEmailProviderOptions {
  apiKey: string;
  from: EmailAddress;
}

function formatFromAddress(from: EmailAddress): string {
  return from.name !== undefined && from.name.length > 0
    ? `${from.name} <${from.email}>`
    : from.email;
}

function isAbortError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const name = (error as { name?: unknown }).name;
  return name === 'AbortError' || name === 'TimeoutError';
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function readResendId(response: Response): Promise<{ id?: string }> {
  try {
    const payload: unknown = await response.json();
    if (
      typeof payload === 'object' &&
      payload !== null &&
      'id' in payload &&
      typeof (payload as { id?: unknown }).id === 'string'
    ) {
      return { id: (payload as { id: string }).id };
    }
  } catch {
    // Ignore malformed response bodies; the provider already accepted the email.
  }
  return {};
}

export class ResendEmailProvider implements EmailProvider {
  public readonly name = 'resend';
  private readonly apiKey: string;
  private readonly from: EmailAddress;

  constructor(options: ResendEmailProviderOptions) {
    this.apiKey = options.apiKey;
    this.from = options.from;
  }

  public async send(message: EmailMessage): Promise<{ id?: string }> {
    const body = JSON.stringify({
      from: formatFromAddress(this.from),
      to: [message.to],
      subject: message.subject,
      html: message.html,
      text: message.text,
    });

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      let response: Response;
      try {
        response = await fetch(RESEND_API_URL, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.apiKey}`,
            'Content-Type': 'application/json',
          },
          body,
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
      } catch (error) {
        if (isAbortError(error)) {
          throw new EmailDeliveryError(this.name, 'Email delivery timed out');
        }

        const retryDelay = RETRY_DELAYS_MS[attempt];
        if (retryDelay !== undefined) {
          await delay(retryDelay);
          continue;
        }

        throw new EmailDeliveryError(this.name, 'Email delivery failed: network error');
      }

      if (response.ok) {
        return await readResendId(response);
      }

      const status = response.status;
      const retryable = status === 429 || status >= 500;
      if (retryable) {
        const retryDelay = RETRY_DELAYS_MS[attempt];
        if (retryDelay !== undefined) {
          await delay(retryDelay);
          continue;
        }
      }

      throw new EmailDeliveryError(this.name, `Email delivery failed with HTTP ${status}`, status);
    }

    throw new EmailDeliveryError(this.name, 'Email delivery failed');
  }
}
