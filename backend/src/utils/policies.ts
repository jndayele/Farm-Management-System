import type { UserRole } from '@prisma/client';
import { hasPermission } from '../constants/permissions.js';

export interface AuthUser {
  id: string;
  farmId: string;
  role: UserRole;
  email: string;
  firstName: string;
  lastName: string;
  sessionId: string;
}

export function isManagerial(role: UserRole): boolean {
  return role === 'OWNER' || role === 'MANAGER';
}

export function canViewCosts(role: UserRole): boolean {
  return hasPermission(role, 'stock:read_costs');
}

export function canAccessTask(user: AuthUser, task: { assignedToId: string | null }): boolean {
  if (isManagerial(user.role)) {
    return true;
  }
  return task.assignedToId === user.id;
}
