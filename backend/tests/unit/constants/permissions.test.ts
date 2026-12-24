import { UserRole } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import {
  PERMISSIONS,
  ROLE_PERMISSIONS,
  type Permission,
  hasAllPermissions,
  hasAnyPermission,
  hasPermission,
} from '../../../src/constants/permissions.js';

const ROLES: readonly UserRole[] = [UserRole.OWNER, UserRole.MANAGER, UserRole.WORKER];

const EXPECTED_ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  OWNER: [
    'farm:read',
    'farm:update',
    'users:list_basic',
    'users:manage',
    'invitations:manage',
    'audit:read',
    'units:read',
    'units:write',
    'inventory:read',
    'inventory:write',
    'stock:in',
    'stock:out',
    'stock:adjust',
    'stock:reverse',
    'stock:read_costs',
    'crops:read',
    'crops:write',
    'activities:read',
    'activities:create',
    'activities:manage',
    'livestock:read',
    'livestock:write',
    'production:read',
    'production:create',
    'production:manage',
    'health:read',
    'health:write',
    'templates:read',
    'templates:write',
    'expenses:read',
    'expenses:write',
    'expenses:reverse',
    'sales:read',
    'sales:write',
    'sales:reverse',
    'sales:override_withdrawal',
    'profit:read',
    'tasks:read_all',
    'tasks:read_own',
    'tasks:write',
    'tasks:update_own',
    'alerts:read_own',
    'dashboard:read',
    'reports:read',
    'reports:export',
  ],
  MANAGER: [
    'farm:read',
    'users:list_basic',
    'units:read',
    'units:write',
    'inventory:read',
    'inventory:write',
    'stock:in',
    'stock:out',
    'stock:adjust',
    'stock:reverse',
    'stock:read_costs',
    'crops:read',
    'crops:write',
    'activities:read',
    'activities:create',
    'activities:manage',
    'livestock:read',
    'livestock:write',
    'production:read',
    'production:create',
    'production:manage',
    'health:read',
    'health:write',
    'templates:read',
    'templates:write',
    'expenses:read',
    'expenses:write',
    'expenses:reverse',
    'sales:read',
    'sales:write',
    'sales:reverse',
    'sales:override_withdrawal',
    'profit:read',
    'tasks:read_all',
    'tasks:read_own',
    'tasks:write',
    'tasks:update_own',
    'alerts:read_own',
    'dashboard:read',
    'reports:read',
    'reports:export',
  ],
  WORKER: [
    'farm:read',
    'units:read',
    'inventory:read',
    'stock:out',
    'crops:read',
    'activities:read',
    'activities:create',
    'livestock:read',
    'production:read',
    'production:create',
    'health:read',
    'tasks:read_own',
    'tasks:update_own',
    'alerts:read_own',
    'dashboard:read',
  ],
};

describe('permission matrix', () => {
  it('exports every permission exactly once', () => {
    expect(new Set(PERMISSIONS).size).toBe(PERMISSIONS.length);
  });

  it('matches ROLE_PERMISSIONS for every role and every permission', () => {
    for (const role of ROLES) {
      const expected = EXPECTED_ROLE_PERMISSIONS[role];
      expect([...ROLE_PERMISSIONS[role]].sort()).toEqual([...expected].sort());

      for (const permission of PERMISSIONS) {
        expect(hasPermission(role, permission), `${role} ${permission}`).toBe(
          expected.includes(permission),
        );
      }
    }
  });

  it('gives workers none of the restricted permissions', () => {
    const restricted: readonly Permission[] = [
      'stock:read_costs',
      'expenses:read',
      'expenses:write',
      'expenses:reverse',
      'sales:read',
      'sales:write',
      'sales:reverse',
      'sales:override_withdrawal',
      'profit:read',
      'reports:read',
      'reports:export',
      'users:manage',
      'audit:read',
      'farm:update',
    ];

    for (const permission of restricted) {
      expect(hasPermission(UserRole.WORKER, permission), permission).toBe(false);
    }
  });

  it('hasAllPermissions requires every permission to be granted', () => {
    expect(hasAllPermissions(UserRole.OWNER, ['farm:update', 'users:manage'])).toBe(true);
    expect(hasAllPermissions(UserRole.MANAGER, ['farm:update', 'users:manage'])).toBe(false);
    expect(hasAllPermissions(UserRole.MANAGER, ['farm:read', 'inventory:write'])).toBe(true);
    expect(hasAllPermissions(UserRole.WORKER, ['farm:read', 'stock:out'])).toBe(true);
    expect(hasAllPermissions(UserRole.WORKER, ['stock:out', 'inventory:write'])).toBe(false);
    expect(hasAllPermissions(UserRole.OWNER, [])).toBe(true);
  });

  it('hasAnyPermission requires at least one permission to be granted', () => {
    expect(hasAnyPermission(UserRole.MANAGER, ['farm:update', 'audit:read'])).toBe(false);
    expect(hasAnyPermission(UserRole.WORKER, ['farm:update', 'tasks:read_own'])).toBe(true);
    expect(hasAnyPermission(UserRole.OWNER, ['audit:read', 'reports:export'])).toBe(true);
    expect(hasAnyPermission(UserRole.OWNER, [])).toBe(false);
  });
});
