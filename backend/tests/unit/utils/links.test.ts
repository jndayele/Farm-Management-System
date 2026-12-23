import { afterEach, describe, expect, it } from 'vitest';
import { resetEnvCache } from '../../../src/config/env.js';
import { buildInvitationUrl, buildPasswordResetUrl } from '../../../src/utils/links.js';

const originalFrontendUrl = process.env['FRONTEND_URL'];

afterEach(() => {
  if (originalFrontendUrl === undefined) {
    delete process.env['FRONTEND_URL'];
  } else {
    process.env['FRONTEND_URL'] = originalFrontendUrl;
  }
  resetEnvCache();
});

describe('email links', () => {
  it('builds reset and invitation links from FRONTEND_URL', () => {
    delete process.env['FRONTEND_URL'];
    resetEnvCache();

    expect(buildPasswordResetUrl('abc123')).toBe(
      'http://localhost:5173/reset-password?token=abc123',
    );
    expect(buildInvitationUrl('abc123')).toBe(
      'http://localhost:5173/accept-invitation?token=abc123',
    );
  });

  it('normalizes trailing slashes on FRONTEND_URL', () => {
    process.env['FRONTEND_URL'] = 'https://app.example.com///';
    resetEnvCache();

    expect(buildPasswordResetUrl('token')).toBe(
      'https://app.example.com/reset-password?token=token',
    );
    expect(buildInvitationUrl('token')).toBe(
      'https://app.example.com/accept-invitation?token=token',
    );
  });

  it('URL-encodes tokens in both links', () => {
    process.env['FRONTEND_URL'] = 'https://app.example.com/';
    resetEnvCache();

    const token = 'a b+c/d=e&f?g#h';
    const encoded = 'a%20b%2Bc%2Fd%3De%26f%3Fg%23h';

    expect(buildPasswordResetUrl(token)).toBe(
      `https://app.example.com/reset-password?token=${encoded}`,
    );
    expect(buildInvitationUrl(token)).toBe(
      `https://app.example.com/accept-invitation?token=${encoded}`,
    );
  });
});
