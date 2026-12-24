import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../../src/app.js';
import { AUDIT_ACTIONS } from '../../../src/constants/auditActions.js';
import { ERROR_CODES } from '../../../src/constants/errorCodes.js';
import { closeTestPrisma, getTestPrisma, resetDatabase } from '../../helpers/db.js';

const sendPasswordChangedEmailMock = vi.fn().mockResolvedValue({ id: 'mock-email-id' });

vi.mock('../../../src/services/email/email.service.js', () => ({
  getEmailService: () => ({
    sendPasswordChangedEmail: sendPasswordChangedEmailMock,
  }),
}));

const CURRENT_PASSWORD = 'SavannaHarvest2026!';
const NEW_PASSWORD = 'GoldenCocoaSeason2027!';
const EMAIL = 'ama@accrafarms.example';

interface AuthBody {
  data: {
    user: { id: string };
    csrfToken: string;
  };
}

interface ErrorBody {
  success: boolean;
  error: {
    code: string;
    message: string;
    details?: Array<{ path?: string; message: string }>;
  };
}

describe('POST /api/v1/auth/change-password (integration)', () => {
  const app = createApp();

  beforeEach(async () => {
    await resetDatabase();
    sendPasswordChangedEmailMock.mockReset();
    sendPasswordChangedEmailMock.mockResolvedValue({ id: 'mock-email-id' });
  });

  afterAll(async () => {
    await closeTestPrisma();
  });

  async function registerAgent() {
    const agent = request.agent(app);
    const res = await agent.post('/api/v1/auth/register').send({
      farmName: 'Accra Valley Farm',
      firstName: 'Ama',
      lastName: 'Mensah',
      email: EMAIL,
      password: CURRENT_PASSWORD,
    });
    expect(res.status).toBe(201);
    const body = res.body as AuthBody;
    return { agent, userId: body.data.user.id, csrfToken: body.data.csrfToken };
  }

  it('returns 401 without session, 403 without CSRF, and 422 on extra keys', async () => {
    const noAuth = await request(app).post('/api/v1/auth/change-password').send({
      currentPassword: CURRENT_PASSWORD,
      newPassword: NEW_PASSWORD,
    });
    expect(noAuth.status).toBe(401);

    const { agent, csrfToken } = await registerAgent();

    const noCsrf = await agent.post('/api/v1/auth/change-password').send({
      currentPassword: CURRENT_PASSWORD,
      newPassword: NEW_PASSWORD,
    });
    expect(noCsrf.status).toBe(403);

    const extraKey = await agent
      .post('/api/v1/auth/change-password')
      .set('X-CSRF-Token', csrfToken)
      .send({
        currentPassword: CURRENT_PASSWORD,
        newPassword: NEW_PASSWORD,
        role: 'OWNER',
      });
    expect(extraKey.status).toBe(422);
  });

  it('returns 422 on currentPassword and records PASSWORD_CHANGE_FAILED when current password is wrong', async () => {
    const { agent, userId, csrfToken } = await registerAgent();

    const res = await agent
      .post('/api/v1/auth/change-password')
      .set('X-CSRF-Token', csrfToken)
      .send({
        currentPassword: 'WrongCurrentPassword1!',
        newPassword: NEW_PASSWORD,
      });

    expect(res.status).toBe(422);
    const body = res.body as ErrorBody;
    expect(body.error.code).toBe(ERROR_CODES.VALIDATION_ERROR);
    expect(body.error.details).toEqual([
      { path: 'currentPassword', message: 'Current password is incorrect' },
    ]);

    const audits = await getTestPrisma().auditLog.findMany({
      where: { userId, action: AUDIT_ACTIONS.PASSWORD_CHANGE_FAILED },
    });
    expect(audits).toHaveLength(1);
    expect(sendPasswordChangedEmailMock).not.toHaveBeenCalled();
  });

  it.each([
    ['weak password', 'short1'],
    ['common password', 'password123'],
    ['same as current password', CURRENT_PASSWORD],
  ])('returns 422 for %s', async (_label, candidate) => {
    const { agent, csrfToken } = await registerAgent();

    const res = await agent
      .post('/api/v1/auth/change-password')
      .set('X-CSRF-Token', csrfToken)
      .send({
        currentPassword: CURRENT_PASSWORD,
        newPassword: candidate,
      });

    expect(res.status).toBe(422);
    expect(sendPasswordChangedEmailMock).not.toHaveBeenCalled();
  });

  it('updates password, keeps current session, revokes other sessions, resets lock counters, audits, and emails', async () => {
    const { agent: currentAgent, userId, csrfToken: currentCsrf } = await registerAgent();
    const prisma = getTestPrisma();

    // Create a second session
    const otherAgent = request.agent(app);
    const otherLogin = await otherAgent
      .post('/api/v1/auth/login')
      .send({ email: EMAIL, password: CURRENT_PASSWORD });
    expect(otherLogin.status).toBe(200);
    const otherCsrf = (otherLogin.body as AuthBody).data.csrfToken;

    // Seed non-zero failure counter to verify reset
    await prisma.user.update({
      where: { id: userId },
      data: { failedLoginAttempts: 3, lockedUntil: new Date(Date.now() - 10_000) },
    });

    const changeRes = await currentAgent
      .post('/api/v1/auth/change-password')
      .set('X-CSRF-Token', currentCsrf)
      .send({
        currentPassword: CURRENT_PASSWORD,
        newPassword: NEW_PASSWORD,
      });

    expect(changeRes.status).toBe(200);
    expect(changeRes.body).toEqual({
      success: true,
      data: { message: 'Password changed' },
    });

    // Current session still refreshes
    const currentRefresh = await currentAgent
      .post('/api/v1/auth/refresh')
      .set('X-CSRF-Token', currentCsrf);
    expect(currentRefresh.status).toBe(200);

    // Other session is revoked
    const otherRefresh = await otherAgent
      .post('/api/v1/auth/refresh')
      .set('X-CSRF-Token', otherCsrf);
    expect(otherRefresh.status).toBe(401);

    // Old password rejected, new password accepted
    const oldLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: EMAIL, password: CURRENT_PASSWORD });
    expect(oldLogin.status).toBe(401);

    const newLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: EMAIL, password: NEW_PASSWORD });
    expect(newLogin.status).toBe(200);

    const updatedUser = await prisma.user.findUnique({ where: { id: userId } });
    expect(updatedUser?.passwordChangedAt).not.toBeNull();
    expect(updatedUser?.failedLoginAttempts).toBe(0);
    expect(updatedUser?.lockedUntil).toBeNull();

    const audits = await prisma.auditLog.findMany({
      where: { userId, action: AUDIT_ACTIONS.PASSWORD_CHANGED },
    });
    expect(audits).toHaveLength(1);
    expect(JSON.stringify(audits[0])).not.toContain(CURRENT_PASSWORD);
    expect(JSON.stringify(audits[0])).not.toContain(NEW_PASSWORD);

    expect(sendPasswordChangedEmailMock).toHaveBeenCalledTimes(1);
    expect(sendPasswordChangedEmailMock).toHaveBeenCalledWith({
      to: EMAIL,
      firstName: 'Ama',
    });
  });

  it('still succeeds when sending the password-changed email fails', async () => {
    sendPasswordChangedEmailMock.mockRejectedValueOnce(new Error('SMTP outage'));
    const { agent, csrfToken } = await registerAgent();

    const res = await agent
      .post('/api/v1/auth/change-password')
      .set('X-CSRF-Token', csrfToken)
      .send({
        currentPassword: CURRENT_PASSWORD,
        newPassword: NEW_PASSWORD,
      });

    expect(res.status).toBe(200);
    expect(sendPasswordChangedEmailMock).toHaveBeenCalledTimes(1);
  });
});
