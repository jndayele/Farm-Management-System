import { getEnv } from '../../config/env.js';
import { createLogger } from '../../config/logger.js';
import { parseFromAddress } from '../../utils/emailAddress.js';
import type { EmailMessage, EmailProvider } from './email.types.js';
import { BrevoEmailProvider } from './providers/brevo.provider.js';
import { ConsoleEmailProvider } from './providers/console.provider.js';
import { ResendEmailProvider } from './providers/resend.provider.js';
import {
  buildInvitationEmail,
  buildPasswordChangedEmail,
  buildPasswordResetEmail,
} from './templates.js';

const emailLogger = createLogger('email-service');

export interface SendPasswordResetEmailInput {
  to: string;
  firstName: string;
  token: string;
}

export interface SendInvitationEmailInput {
  to: string;
  inviterName: string;
  farmName: string;
  role: string;
  token: string;
}

export interface SendPasswordChangedEmailInput {
  to: string;
  firstName: string;
}

function getRecipientDomain(address: string): string {
  const atIndex = address.lastIndexOf('@');
  return atIndex >= 0 ? address.slice(atIndex + 1) : 'unknown';
}

function createProvider(): EmailProvider {
  const env = getEnv();

  if (env.EMAIL_PROVIDER === 'resend') {
    if (env.EMAIL_API_KEY === undefined) {
      throw new Error('EMAIL_API_KEY is required when EMAIL_PROVIDER is "resend"');
    }
    return new ResendEmailProvider({
      apiKey: env.EMAIL_API_KEY,
      from: parseFromAddress(env.EMAIL_FROM),
    });
  }

  if (env.EMAIL_PROVIDER === 'brevo') {
    if (env.EMAIL_API_KEY === undefined) {
      throw new Error('EMAIL_API_KEY is required when EMAIL_PROVIDER is "brevo"');
    }
    return new BrevoEmailProvider({
      apiKey: env.EMAIL_API_KEY,
      from: parseFromAddress(env.EMAIL_FROM),
    });
  }

  return new ConsoleEmailProvider();
}

export class EmailService {
  public constructor(public readonly provider: EmailProvider) {}

  public async send(message: EmailMessage): Promise<{ id?: string }> {
    const result = await this.provider.send(message);
    emailLogger.info(
      {
        provider: this.provider.name,
        recipientDomain: getRecipientDomain(message.to),
      },
      'email sent',
    );
    return result;
  }

  public async sendPasswordResetEmail(
    input: SendPasswordResetEmailInput,
  ): Promise<{ id?: string }> {
    const template = buildPasswordResetEmail({
      firstName: input.firstName,
      token: input.token,
    });
    return this.send({ to: input.to, ...template });
  }

  public async sendInvitationEmail(input: SendInvitationEmailInput): Promise<{ id?: string }> {
    const template = buildInvitationEmail({
      inviterName: input.inviterName,
      farmName: input.farmName,
      role: input.role,
      token: input.token,
    });
    return this.send({ to: input.to, ...template });
  }

  public async sendPasswordChangedEmail(
    input: SendPasswordChangedEmailInput,
  ): Promise<{ id?: string }> {
    const template = buildPasswordChangedEmail({ firstName: input.firstName });
    return this.send({ to: input.to, ...template });
  }
}

let emailService: EmailService | null = null;

export function getEmailService(): EmailService {
  if (emailService === null) {
    emailService = new EmailService(createProvider());
  }
  return emailService;
}

export function resetEmailServiceForTests(): void {
  emailService = null;
}
