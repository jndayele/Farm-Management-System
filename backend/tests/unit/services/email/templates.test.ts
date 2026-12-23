import { afterEach, describe, expect, it } from 'vitest';
import { resetEnvCache } from '../../../../src/config/env.js';
import {
  buildInvitationEmail,
  buildPasswordChangedEmail,
  buildPasswordResetEmail,
} from '../../../../src/services/email/templates.js';

const ENV_KEYS = ['PASSWORD_RESET_TTL_MINUTES', 'INVITATION_TTL_DAYS', 'FRONTEND_URL'] as const;

const originalEnv: Partial<Record<(typeof ENV_KEYS)[number], string>> = {};
for (const key of ENV_KEYS) {
  const value = process.env[key];
  if (value !== undefined) {
    originalEnv[key] = value;
  }
}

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
});

describe('password reset template', () => {
  it('escapes HTML injection values, encodes the token, and includes expiry and guidance', () => {
    const firstName = '<script>alert(1)</script> "Ada" O\'Brien `x`';
    const token = 'tok en+/=?';
    const encodedToken = encodeURIComponent(token);

    const result = buildPasswordResetEmail({ firstName, token });

    expect(result.subject).toBe('Reset your Farm Management password');
    expect(result.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(result.html).toContain('&quot;Ada&quot;');
    expect(result.html).toContain('&#39;Brien');
    expect(result.html).toContain('&#96;x&#96;');
    expect(result.html).not.toContain('<script>');
    expect(result.html).toContain('This link expires in 60 minutes.');
    expect(result.html).toContain('If you did not request a password reset');
    expect(result.html).toContain(
      `href="http://localhost:5173/reset-password?token=${encodedToken}"`,
    );
    expect(result.html).toContain(`http://localhost:5173/reset-password?token=${encodedToken}`);

    expect(result.text).toContain(firstName);
    expect(result.text).toContain(`http://localhost:5173/reset-password?token=${encodedToken}`);
    expect(result.text).toContain('This link expires in 60 minutes.');
    expect(result.text).toContain('If you did not request a password reset');
  });
});

describe('invitation template', () => {
  it('escapes every interpolated value, encodes the token, and includes expiry and guidance', () => {
    const inviterName = '<script>alert(1)</script> "Inviter"';
    const farmName = '<img src=x onerror="alert(1)"> \'Green` Acres';
    const role = '<b>Farm Owner</b>';
    const token = 'invite token&next=1';
    const encodedToken = encodeURIComponent(token);

    const result = buildInvitationEmail({ inviterName, farmName, role, token });

    expect(result.subject).toBe('You have been invited to join a farm');
    expect(result.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(result.html).toContain('&quot;Inviter&quot;');
    expect(result.html).toContain('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');
    expect(result.html).toContain('&#39;Green&#96; Acres');
    expect(result.html).toContain('&lt;b&gt;Farm Owner&lt;/b&gt;');
    expect(result.html).not.toContain('<script>');
    expect(result.html).not.toContain('<img src=x');
    expect(result.html).not.toContain('<b>Farm Owner</b>');
    expect(result.html).toContain('This link expires in 7 days.');
    expect(result.html).toContain('If you were not expecting this invitation');
    expect(result.html).toContain(
      `href="http://localhost:5173/accept-invitation?token=${encodedToken}"`,
    );
    expect(result.html).toContain(`http://localhost:5173/accept-invitation?token=${encodedToken}`);

    expect(result.text).toContain(inviterName);
    expect(result.text).toContain(farmName);
    expect(result.text).toContain(role);
    expect(result.text).toContain(`http://localhost:5173/accept-invitation?token=${encodedToken}`);
    expect(result.text).toContain('This link expires in 7 days.');
    expect(result.text).toContain('If you were not expecting this invitation');
  });
});

describe('password changed template', () => {
  it('escapes the first name and includes the did-not-request guidance in both versions', () => {
    const firstName = '<script>alert(1)</script> "Ada" O\'Brien';
    const result = buildPasswordChangedEmail({ firstName });

    expect(result.subject).toBe('Your Farm Management password was changed');
    expect(result.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(result.html).toContain('&quot;Ada&quot;');
    expect(result.html).toContain('&#39;Brien');
    expect(result.html).not.toContain('<script>');
    expect(result.html).toContain('If you did not make this change');
    expect(result.text).toContain(firstName);
    expect(result.text).toContain('If you did not make this change');
  });
});

describe('template configuration', () => {
  it('uses TTL values from env and normalizes FRONTEND_URL', () => {
    process.env['PASSWORD_RESET_TTL_MINUTES'] = '30';
    process.env['INVITATION_TTL_DAYS'] = '3';
    process.env['FRONTEND_URL'] = 'https://farm.example.com/';
    resetEnvCache();

    const reset = buildPasswordResetEmail({ firstName: 'Ada', token: 't' });
    expect(reset.html).toContain('This link expires in 30 minutes.');
    expect(reset.text).toContain('This link expires in 30 minutes.');
    expect(reset.html).toContain('https://farm.example.com/reset-password?token=t');

    const invitation = buildInvitationEmail({
      inviterName: 'Ada',
      farmName: 'Green Acres',
      role: 'Owner',
      token: 't',
    });
    expect(invitation.html).toContain('This link expires in 3 days.');
    expect(invitation.text).toContain('This link expires in 3 days.');
    expect(invitation.html).toContain('https://farm.example.com/accept-invitation?token=t');
  });
});
