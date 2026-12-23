import { getEnv } from '../config/env.js';

function getFrontendBaseUrl(): string {
  return getEnv().FRONTEND_URL.replace(/\/+$/, '');
}

export function buildPasswordResetUrl(token: string): string {
  return `${getFrontendBaseUrl()}/reset-password?token=${encodeURIComponent(token)}`;
}

export function buildInvitationUrl(token: string): string {
  return `${getFrontendBaseUrl()}/accept-invitation?token=${encodeURIComponent(token)}`;
}
