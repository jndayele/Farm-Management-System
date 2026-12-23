import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const info = vi.fn();
  const createLogger = vi.fn(() => ({ info }));
  return { info, createLogger };
});

vi.mock('../../../../src/config/logger.js', () => ({
  createLogger: mocks.createLogger,
}));

import { resetEnvCache } from '../../../../src/config/env.js';
import { EmailDeliveryError } from '../../../../src/services/email/email.errors.js';
import type { EmailMessage, EmailProvider } from '../../../../src/services/email/email.types.js';
import {
  EmailService,
  getEmailService,
  resetEmailServiceForTests,
} from '../../../../src/services/email/email.service.js';

const ENV_KEYS = ['EMAIL_PROVIDER', 'EMAIL_API_KEY', 'EMAIL_FROM'] as const;
const originalEnv: Partial<Record<(typeof ENV_KEYS)[number], string>> = {};
for (const key of ENV_KEYS) {
  const value = process.env[key];
  if (value !== undefined) {
    originalEnv[key] = value;
  }
}

function createStubProvider(result: { id?: string } = { id: 'message-1' }): {
  provider: EmailProvider;
  send: ReturnType<typeof vi.fn<EmailProvider['send']>>;
} {
  const send = vi.fn<EmailProvider['send']>().mockResolvedValue(result);
  return { provider: { name: 'stub', send }, send };
}

beforeEach(() => {
  vi.clearAllMocks();
  resetEmailServiceForTests();
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    const value = originalEnv[key];
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
  resetEnvCache();
  resetEmailServiceForTests();
  vi.clearAllMocks();
});

describe('getEmailService provider selection', () => {
  it('chooses the console provider and reuses the singleton', () => {
    process.env['EMAIL_PROVIDER'] = 'console';
    resetEnvCache();

    const service = getEmailService();

    expect(service.provider.name).toBe('console');
    expect(getEmailService()).toBe(service);
  });

  it('chooses the resend provider when configured', () => {
    process.env['EMAIL_PROVIDER'] = 'resend';
    process.env['EMAIL_API_KEY'] = 'resend-test-key';
    process.env['EMAIL_FROM'] = 'Farm <no-reply@example.com>';
    resetEnvCache();
    resetEmailServiceForTests();

    expect(getEmailService().provider.name).toBe('resend');
  });

  it('chooses the brevo provider when configured', () => {
    process.env['EMAIL_PROVIDER'] = 'brevo';
    process.env['EMAIL_API_KEY'] = 'brevo-test-key';
    process.env['EMAIL_FROM'] = 'Farm <no-reply@example.com>';
    resetEnvCache();
    resetEmailServiceForTests();

    expect(getEmailService().provider.name).toBe('brevo');
  });
});

describe('EmailService helper methods', () => {
  it('sendPasswordResetEmail builds the message and logs only the recipient domain', async () => {
    const { provider, send } = createStubProvider();
    const service = new EmailService(provider);
    const token = 'reset token+/=';
    const encodedToken = encodeURIComponent(token);

    await expect(
      service.sendPasswordResetEmail({
        to: 'farmer@example.com',
        firstName: '<script>alert(1)</script>',
        token,
      }),
    ).resolves.toEqual({ id: 'message-1' });

    expect(send).toHaveBeenCalledTimes(1);
    const message = send.mock.calls[0]?.[0];
    expect(message?.to).toBe('farmer@example.com');
    expect(message?.subject).toBe('Reset your Farm Management password');
    expect(message?.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(message?.html).not.toContain('<script>alert(1)</script>');
    expect(message?.html).toContain(`http://localhost:5173/reset-password?token=${encodedToken}`);
    expect(message?.text).toContain(`http://localhost:5173/reset-password?token=${encodedToken}`);

    expect(mocks.info).toHaveBeenCalledTimes(1);
    const [fields, logMessage] = mocks.info.mock.calls[0] as [Record<string, unknown>, string];
    expect(logMessage).toBe('email sent');
    expect(fields).toEqual({ provider: 'stub', recipientDomain: 'example.com' });
    const logged = `${JSON.stringify(fields)} ${logMessage}`;
    expect(logged).not.toContain('farmer@example.com');
    expect(logged).not.toContain('<script>');
    expect(logged).not.toContain(encodedToken);
    expect(logged).not.toContain('Reset your Farm Management password');
  });

  it('sendInvitationEmail builds the invitation message with escaped values', async () => {
    const { provider, send } = createStubProvider();
    const service = new EmailService(provider);
    const token = 'invite token&next=1';
    const encodedToken = encodeURIComponent(token);

    await expect(
      service.sendInvitationEmail({
        to: 'newfarmer@example.org',
        inviterName: '<script>alert(1)</script> "Inviter"',
        farmName: '<img src=x onerror="x">',
        role: '<b>Owner</b>',
        token,
      }),
    ).resolves.toEqual({ id: 'message-1' });

    expect(send).toHaveBeenCalledTimes(1);
    const message = send.mock.calls[0]?.[0];
    expect(message?.to).toBe('newfarmer@example.org');
    expect(message?.subject).toBe('You have been invited to join a farm');
    expect(message?.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(message?.html).toContain('&lt;img src=x onerror=&quot;x&quot;&gt;');
    expect(message?.html).toContain('&lt;b&gt;Owner&lt;/b&gt;');
    expect(message?.html).not.toContain('<script>');
    expect(message?.html).toContain(
      `http://localhost:5173/accept-invitation?token=${encodedToken}`,
    );
    expect(message?.text).toContain(
      `http://localhost:5173/accept-invitation?token=${encodedToken}`,
    );

    const [fields, logMessage] = mocks.info.mock.calls[0] as [Record<string, unknown>, string];
    expect(logMessage).toBe('email sent');
    expect(fields).toEqual({ provider: 'stub', recipientDomain: 'example.org' });
    expect(JSON.stringify(fields)).not.toContain('newfarmer@example.org');
  });

  it('sendPasswordChangedEmail builds the notice message', async () => {
    const { provider, send } = createStubProvider();
    const service = new EmailService(provider);

    await expect(
      service.sendPasswordChangedEmail({
        to: 'farmer@example.com',
        firstName: '<script>alert(1)</script>',
      }),
    ).resolves.toEqual({ id: 'message-1' });

    expect(send).toHaveBeenCalledTimes(1);
    const message = send.mock.calls[0]?.[0];
    expect(message?.to).toBe('farmer@example.com');
    expect(message?.subject).toBe('Your Farm Management password was changed');
    expect(message?.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(message?.html).not.toContain('<script>alert(1)</script>');
    expect(message?.text).toContain('<script>alert(1)</script>');

    const [fields] = mocks.info.mock.calls[0] as [Record<string, unknown>];
    expect(fields).toEqual({ provider: 'stub', recipientDomain: 'example.com' });
  });

  it('send returns the provider result and falls back to an unknown domain', async () => {
    const send = vi.fn<EmailProvider['send']>().mockResolvedValue({ id: 'direct-id' });
    const service = new EmailService({ name: 'stub', send });
    const message: EmailMessage = {
      to: 'not-an-email',
      subject: 'Subject',
      html: '<p>Body</p>',
      text: 'Body',
    };

    await expect(service.send(message)).resolves.toEqual({ id: 'direct-id' });

    const [fields, logMessage] = mocks.info.mock.calls[0] as [Record<string, unknown>, string];
    expect(logMessage).toBe('email sent');
    expect(fields).toEqual({ provider: 'stub', recipientDomain: 'unknown' });
  });

  it('rethrows EmailDeliveryError without logging a success', async () => {
    const error = new EmailDeliveryError('stub', 'Email delivery failed with HTTP 500', 500);
    const send = vi.fn<EmailProvider['send']>().mockRejectedValue(error);
    const service = new EmailService({ name: 'stub', send });

    await expect(
      service.send({
        to: 'farmer@example.com',
        subject: 'Subject',
        html: '<p>Body</p>',
        text: 'Body',
      }),
    ).rejects.toBe(error);
    expect(mocks.info).not.toHaveBeenCalled();
  });
});
