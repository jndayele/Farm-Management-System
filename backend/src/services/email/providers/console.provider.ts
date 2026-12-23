import { createLogger } from '../../../config/logger.js';
import type { EmailMessage, EmailProvider } from '../email.types.js';

const consoleLogger = createLogger('email-console-provider');

export class ConsoleEmailProvider implements EmailProvider {
  public readonly name = 'console';

  public send(message: EmailMessage): Promise<{ id?: string }> {
    try {
      const fields: Record<string, unknown> = {
        to: message.to,
        subject: message.subject,
      };

      if (process.env['NODE_ENV'] !== 'production') {
        fields['text'] = message.text;
      }

      consoleLogger.info(fields, 'email sent via console provider');
    } catch {
      // The console provider must never cause an email delivery failure.
    }

    return Promise.resolve({});
  }
}
