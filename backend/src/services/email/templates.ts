import { getEnv } from '../../config/env.js';
import { escapeHtml } from '../../utils/html.js';
import { buildInvitationUrl, buildPasswordResetUrl } from '../../utils/links.js';

export interface EmailTemplateContent {
  subject: string;
  html: string;
  text: string;
}

export interface PasswordResetTemplateInput {
  firstName: string;
  token: string;
}

export interface InvitationTemplateInput {
  inviterName: string;
  farmName: string;
  role: string;
  token: string;
}

export interface PasswordChangedTemplateInput {
  firstName: string;
}

const BODY_STYLE =
  'margin:0;padding:24px;background-color:#f5f5f5;font-family:Arial,Helvetica,sans-serif;color:#1f2937;';
const CARD_STYLE =
  'max-width:560px;margin:0 auto;padding:32px 24px;background-color:#ffffff;border-radius:8px;line-height:1.5;';
const BUTTON_STYLE =
  'display:inline-block;padding:12px 20px;background-color:#166534;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:bold;';
const URL_STYLE = 'color:#166534;word-break:break-all;';

function buildHtml(body: string): string {
  return `<!doctype html>
<html lang="en">
  <body style="${BODY_STYLE}">
    <div style="${CARD_STYLE}">
      ${body}
    </div>
  </body>
</html>`;
}

function buildActionBlock(url: string, label: string): { html: string; text: string } {
  const escapedUrl = escapeHtml(url);
  const escapedLabel = escapeHtml(label);
  return {
    html: `<p style="margin:24px 0;"><a href="${escapedUrl}" style="${BUTTON_STYLE}">${escapedLabel}</a></p>
      <p style="margin:16px 0;">Or copy and paste this link into your browser:<br /><span style="${URL_STYLE}">${escapedUrl}</span></p>`,
    text: url,
  };
}

export function buildPasswordResetEmail(input: PasswordResetTemplateInput): EmailTemplateContent {
  const expiresInMinutes = getEnv().PASSWORD_RESET_TTL_MINUTES as unknown as number;
  const resetUrl = buildPasswordResetUrl(input.token);
  const escapedFirstName = escapeHtml(input.firstName);
  const action = buildActionBlock(resetUrl, 'Reset password');

  const subject = 'Reset your Farm Management password';
  const html = buildHtml(`
        <h1 style="margin:0 0 16px;font-size:20px;color:#111827;">Reset your password</h1>
        <p style="margin:0 0 16px;">Hi ${escapedFirstName},</p>
        <p style="margin:0 0 16px;">We received a request to reset your Farm Management password.</p>
        ${action.html}
        <p style="margin:0 0 16px;">This link expires in ${expiresInMinutes} minutes.</p>
        <p style="margin:0;color:#4b5563;">If you did not request a password reset, you can safely ignore this email; your password will not change.</p>
      `);
  const text = `Hi ${input.firstName},

We received a request to reset your Farm Management password.

Reset your password: ${action.text}

This link expires in ${expiresInMinutes} minutes.

If you did not request a password reset, you can safely ignore this email; your password will not change.`;

  return { subject, html, text };
}

export function buildInvitationEmail(input: InvitationTemplateInput): EmailTemplateContent {
  const expiresInDays = getEnv().INVITATION_TTL_DAYS as unknown as number;
  const invitationUrl = buildInvitationUrl(input.token);
  const escapedInviterName = escapeHtml(input.inviterName);
  const escapedFarmName = escapeHtml(input.farmName);
  const escapedRole = escapeHtml(input.role);
  const action = buildActionBlock(invitationUrl, 'Accept invitation');

  const subject = 'You have been invited to join a farm';
  const html = buildHtml(`
        <h1 style="margin:0 0 16px;font-size:20px;color:#111827;">You have been invited</h1>
        <p style="margin:0 0 16px;">${escapedInviterName} invited you to join ${escapedFarmName} as ${escapedRole}.</p>
        ${action.html}
        <p style="margin:0 0 16px;">This link expires in ${expiresInDays} days.</p>
        <p style="margin:0;color:#4b5563;">If you were not expecting this invitation, you can safely ignore this email.</p>
      `);
  const text = `${input.inviterName} invited you to join ${input.farmName} as ${input.role}.

Accept invitation: ${action.text}

This link expires in ${expiresInDays} days.

If you were not expecting this invitation, you can safely ignore this email.`;

  return { subject, html, text };
}

export function buildPasswordChangedEmail(
  input: PasswordChangedTemplateInput,
): EmailTemplateContent {
  const escapedFirstName = escapeHtml(input.firstName);

  const subject = 'Your Farm Management password was changed';
  const html = buildHtml(`
        <h1 style="margin:0 0 16px;font-size:20px;color:#111827;">Password changed</h1>
        <p style="margin:0 0 16px;">Hi ${escapedFirstName},</p>
        <p style="margin:0 0 16px;">Your Farm Management password was changed successfully.</p>
        <p style="margin:0;color:#4b5563;">If you did not make this change, reset your password immediately and contact support.</p>
      `);
  const text = `Hi ${input.firstName},

Your Farm Management password was changed successfully.

If you did not make this change, reset your password immediately and contact support.`;

  return { subject, html, text };
}
