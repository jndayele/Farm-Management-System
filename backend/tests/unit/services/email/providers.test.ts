import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const info = vi.fn();
  const createLogger = vi.fn(() => ({ info }));
  return { info, createLogger };
});

vi.mock('../../../../src/config/logger.js', () => ({
  createLogger: mocks.createLogger,
}));

import { EmailDeliveryError } from '../../../../src/services/email/email.errors.js';
import type { EmailMessage, EmailProvider } from '../../../../src/services/email/email.types.js';
import { BrevoEmailProvider } from '../../../../src/services/email/providers/brevo.provider.js';
import { ConsoleEmailProvider } from '../../../../src/services/email/providers/console.provider.js';
import { ResendEmailProvider } from '../../../../src/services/email/providers/resend.provider.js';

const API_KEY = 'super-secret-api-key';
const RECIPIENT = 'farmer@example.com';
const FROM = { name: 'Farm Management', email: 'no-reply@example.com' };
const MESSAGE: EmailMessage = {
  to: RECIPIENT,
  subject: 'Hello farmer',
  html: '<p>Hello</p>',
  text: 'Hello farmer, this is the text body.',
};

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function parseRequestBody(init: RequestInit | undefined): unknown {
  const body = init?.body;
  if (typeof body !== 'string') {
    throw new Error('Expected a JSON string request body');
  }
  return JSON.parse(body) as unknown;
}

interface ProviderCase {
  name: string;
  create: () => EmailProvider;
  successResponse: () => Response;
  expectedId: string;
}

const providerCases: ProviderCase[] = [
  {
    name: 'resend',
    create: () => new ResendEmailProvider({ apiKey: API_KEY, from: FROM }),
    successResponse: () => jsonResponse(200, { id: 'resend-id' }),
    expectedId: 'resend-id',
  },
  {
    name: 'brevo',
    create: () => new BrevoEmailProvider({ apiKey: API_KEY, from: FROM }),
    successResponse: () => jsonResponse(200, { messageId: 'brevo-id' }),
    expectedId: 'brevo-id',
  },
];

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ResendEmailProvider', () => {
  it('sends the exact expected request and returns the response id', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse(200, { id: 'resend-message-id' }));
    vi.stubGlobal('fetch', fetchMock);

    const provider = new ResendEmailProvider({ apiKey: API_KEY, from: FROM });
    const result = await provider.send(MESSAGE);

    expect(result).toEqual({ id: 'resend-message-id' });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init?.method).toBe('POST');
    expect(init?.headers).toEqual({
      Authorization: `Bearer ${API_KEY}`,
      'Content-Type': 'application/json',
    });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(parseRequestBody(init)).toEqual({
      from: 'Farm Management <no-reply@example.com>',
      to: [RECIPIENT],
      subject: MESSAGE.subject,
      html: MESSAGE.html,
      text: MESSAGE.text,
    });
  });

  it('formats a bare from address and tolerates a response without an id', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('not json', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const provider = new ResendEmailProvider({
      apiKey: API_KEY,
      from: { email: 'no-reply@example.com' },
    });
    const result = await provider.send(MESSAGE);

    expect(result).toEqual({});
    const [, init] = fetchMock.mock.calls[0] ?? [];
    expect(parseRequestBody(init)).toMatchObject({
      from: 'no-reply@example.com',
    });
  });
});

describe('BrevoEmailProvider', () => {
  it('sends the exact expected request and returns the response id', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse(200, { messageId: 'brevo-message-id' }));
    vi.stubGlobal('fetch', fetchMock);

    const provider = new BrevoEmailProvider({ apiKey: API_KEY, from: FROM });
    const result = await provider.send(MESSAGE);

    expect(result).toEqual({ id: 'brevo-message-id' });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(init?.method).toBe('POST');
    expect(init?.headers).toEqual({
      'api-key': API_KEY,
      'Content-Type': 'application/json',
    });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(parseRequestBody(init)).toEqual({
      sender: { name: 'Farm Management', email: 'no-reply@example.com' },
      to: [{ email: RECIPIENT }],
      subject: MESSAGE.subject,
      htmlContent: MESSAGE.html,
      textContent: MESSAGE.text,
    });
  });

  it('omits the sender name when only an email is configured', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse(200, { unexpected: 'shape' }));
    vi.stubGlobal('fetch', fetchMock);

    const provider = new BrevoEmailProvider({
      apiKey: API_KEY,
      from: { email: 'no-reply@example.com' },
    });
    const result = await provider.send(MESSAGE);

    expect(result).toEqual({});
    const [, init] = fetchMock.mock.calls[0] ?? [];
    expect(parseRequestBody(init)).toMatchObject({
      sender: { email: 'no-reply@example.com' },
    });
  });
});

describe.each(providerCases)('$name provider failures and retries', (providerCase) => {
  it('does not retry a 400 response and throws EmailDeliveryError without secrets', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        jsonResponse(400, { error: `bad request for ${RECIPIENT} using ${API_KEY}` }),
      );
    vi.stubGlobal('fetch', fetchMock);

    const provider = providerCase.create();
    const error = await provider.send(MESSAGE).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(EmailDeliveryError);
    const deliveryError = error as EmailDeliveryError;
    expect(deliveryError.provider).toBe(providerCase.name);
    expect(deliveryError.status).toBe(400);
    expect(deliveryError.message).toContain('HTTP 400');
    expect(deliveryError.message).not.toContain(API_KEY);
    expect(deliveryError.message).not.toContain(RECIPIENT);
    expect(deliveryError.message).not.toContain(MESSAGE.html);
    expect(deliveryError.message).not.toContain(MESSAGE.text);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retries a 503 response and succeeds', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(503, { error: 'unavailable' }))
      .mockResolvedValueOnce(providerCase.successResponse());
    vi.stubGlobal('fetch', fetchMock);

    const provider = providerCase.create();
    const result = await provider.send(MESSAGE);

    expect(result).toEqual({ id: providerCase.expectedId });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('retries a 429 response and succeeds', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(429, { error: 'rate limited' }))
      .mockResolvedValueOnce(providerCase.successResponse());
    vi.stubGlobal('fetch', fetchMock);

    const provider = providerCase.create();
    const result = await provider.send(MESSAGE);

    expect(result).toEqual({ id: providerCase.expectedId });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('throws EmailDeliveryError after three 503 responses', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse(503, { error: 'unavailable' }));
    vi.stubGlobal('fetch', fetchMock);

    const provider = providerCase.create();
    const error = await provider.send(MESSAGE).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(EmailDeliveryError);
    const deliveryError = error as EmailDeliveryError;
    expect(deliveryError.provider).toBe(providerCase.name);
    expect(deliveryError.status).toBe(503);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('retries network errors and succeeds', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(providerCase.successResponse());
    vi.stubGlobal('fetch', fetchMock);

    const provider = providerCase.create();
    const result = await provider.send(MESSAGE);

    expect(result).toEqual({ id: providerCase.expectedId });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('throws EmailDeliveryError after three network errors', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('fetch failed'));
    vi.stubGlobal('fetch', fetchMock);

    const provider = providerCase.create();
    const error = await provider.send(MESSAGE).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(EmailDeliveryError);
    const deliveryError = error as EmailDeliveryError;
    expect(deliveryError.provider).toBe(providerCase.name);
    expect(deliveryError.status).toBeUndefined();
    expect(deliveryError.message).toContain('network error');
    expect(deliveryError.message).not.toContain(API_KEY);
    expect(deliveryError.message).not.toContain(RECIPIENT);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('throws EmailDeliveryError on an AbortError timeout without retrying', async () => {
    const abortError = new DOMException('The operation was aborted due to timeout', 'AbortError');
    const fetchMock = vi.fn<typeof fetch>().mockRejectedValue(abortError);
    vi.stubGlobal('fetch', fetchMock);

    const provider = providerCase.create();
    const error = await provider.send(MESSAGE).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(EmailDeliveryError);
    const deliveryError = error as EmailDeliveryError;
    expect(deliveryError.provider).toBe(providerCase.name);
    expect(deliveryError.status).toBeUndefined();
    expect(deliveryError.message).toContain('timed out');
    expect(deliveryError.message).not.toContain(API_KEY);
    expect(deliveryError.message).not.toContain(RECIPIENT);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('treats a TimeoutError rejection as a timeout', async () => {
    const timeoutError = Object.assign(new Error('timed out'), { name: 'TimeoutError' });
    const fetchMock = vi.fn<typeof fetch>().mockRejectedValue(timeoutError);
    vi.stubGlobal('fetch', fetchMock);

    const provider = providerCase.create();

    await expect(provider.send(MESSAGE)).rejects.toBeInstanceOf(EmailDeliveryError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('ConsoleEmailProvider', () => {
  const originalNodeEnv = process.env['NODE_ENV'];

  afterEach(() => {
    if (originalNodeEnv === undefined) {
      delete process.env['NODE_ENV'];
    } else {
      process.env['NODE_ENV'] = originalNodeEnv;
    }
  });

  it('logs recipient, subject, and text body outside production', async () => {
    process.env['NODE_ENV'] = 'development';
    const provider = new ConsoleEmailProvider();

    await expect(provider.send(MESSAGE)).resolves.toEqual({});

    expect(mocks.info).toHaveBeenCalledTimes(1);
    const [fields, logMessage] = mocks.info.mock.calls[0] as [Record<string, unknown>, string];
    expect(fields).toEqual({
      to: RECIPIENT,
      subject: MESSAGE.subject,
      text: MESSAGE.text,
    });
    expect(logMessage).toContain('console');
  });

  it('does not log the text body when NODE_ENV is production', async () => {
    process.env['NODE_ENV'] = 'production';
    const provider = new ConsoleEmailProvider();

    await expect(provider.send(MESSAGE)).resolves.toEqual({});

    expect(mocks.info).toHaveBeenCalledTimes(1);
    const [fields] = mocks.info.mock.calls[0] as [Record<string, unknown>];
    expect(fields).toEqual({ to: RECIPIENT, subject: MESSAGE.subject });
    expect(JSON.stringify(fields)).not.toContain(MESSAGE.text);
  });

  it('never throws even when the logger fails', async () => {
    process.env['NODE_ENV'] = 'development';
    mocks.info.mockImplementationOnce(() => {
      throw new Error('logger unavailable');
    });
    const provider = new ConsoleEmailProvider();

    await expect(provider.send(MESSAGE)).resolves.toEqual({});
  });
});
