import type { UserRole } from '@prisma/client';

export const PERMISSIONS = [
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
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  OWNER: [...PERMISSIONS],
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

const rolePermissionSets = new Map<UserRole, ReadonlySet<Permission>>(
  Object.entries(ROLE_PERMISSIONS).map(([role, permissions]) => [
    role as UserRole,
    new Set(permissions),
  ]),
);

function getRolePermissions(role: UserRole): ReadonlySet<Permission> {
  return rolePermissionSets.get(role) ?? new Set<Permission>();
}

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return getRolePermissions(role).has(permission);
}

export function hasAllPermissions(role: UserRole, permissions: readonly Permission[]): boolean {
  const granted = getRolePermissions(role);
  return permissions.every((permission) => granted.has(permission));
}

export function hasAnyPermission(role: UserRole, permissions: readonly Permission[]): boolean {
  const granted = getRolePermissions(role);
  return permissions.some((permission) => granted.has(permission));
}
