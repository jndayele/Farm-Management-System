import { UserRole } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import {
  canAccessTask,
  canViewCosts,
  isManagerial,
  type AuthUser,
} from '../../../src/utils/policies.js';

function makeUser(role: UserRole): AuthUser {
  return {
    id: 'user-1',
    farmId: 'farm-1',
    role,
    email: 'user@test.local',
    firstName: 'Test',
    lastName: 'User',
    sessionId: 'session-1',
  };
}

describe('policies', () => {
  it('isManagerial is true only for OWNER and MANAGER', () => {
    expect(isManagerial(UserRole.OWNER)).toBe(true);
    expect(isManagerial(UserRole.MANAGER)).toBe(true);
    expect(isManagerial(UserRole.WORKER)).toBe(false);
  });

  it('canViewCosts is true for roles with stock:read_costs', () => {
    expect(canViewCosts(UserRole.OWNER)).toBe(true);
    expect(canViewCosts(UserRole.MANAGER)).toBe(true);
    expect(canViewCosts(UserRole.WORKER)).toBe(false);
  });

  it('canAccessTask allows managerial roles to access any task', () => {
    const owner = makeUser(UserRole.OWNER);
    const manager = makeUser(UserRole.MANAGER);

    expect(canAccessTask(owner, { assignedToId: owner.id })).toBe(true);
    expect(canAccessTask(owner, { assignedToId: 'other-user' })).toBe(true);
    expect(canAccessTask(owner, { assignedToId: null })).toBe(true);

    expect(canAccessTask(manager, { assignedToId: manager.id })).toBe(true);
    expect(canAccessTask(manager, { assignedToId: 'other-user' })).toBe(true);
    expect(canAccessTask(manager, { assignedToId: null })).toBe(true);
  });

  it('canAccessTask allows workers only when the task is assigned to them', () => {
    const worker = makeUser(UserRole.WORKER);

    expect(canAccessTask(worker, { assignedToId: worker.id })).toBe(true);
    expect(canAccessTask(worker, { assignedToId: 'other-user' })).toBe(false);
    expect(canAccessTask(worker, { assignedToId: null })).toBe(false);
  });
});
