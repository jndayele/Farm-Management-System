import type { Farm, User, UserRole } from '@prisma/client';

export type PublicUserSource = Pick<
  User,
  | 'id'
  | 'email'
  | 'firstName'
  | 'lastName'
  | 'phone'
  | 'role'
  | 'isActive'
  | 'emailNotificationsEnabled'
  | 'lastLoginAt'
  | 'createdAt'
>;

export interface PublicUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  role: UserRole;
  isActive: boolean;
  emailNotificationsEnabled: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
}

export type PublicFarmSource = Pick<
  Farm,
  | 'id'
  | 'name'
  | 'description'
  | 'address'
  | 'region'
  | 'district'
  | 'phone'
  | 'email'
  | 'currency'
  | 'timezone'
>;

export interface PublicFarm {
  id: string;
  name: string;
  description: string | null;
  address: string | null;
  region: string | null;
  district: string | null;
  phone: string | null;
  email: string | null;
  currency: string;
  timezone: string;
}

export function toPublicUser(user: PublicUserSource): PublicUser {
  return {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    phone: user.phone,
    role: user.role,
    isActive: user.isActive,
    emailNotificationsEnabled: user.emailNotificationsEnabled,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
  };
}

export function toPublicFarm(farm: PublicFarmSource): PublicFarm {
  return {
    id: farm.id,
    name: farm.name,
    description: farm.description,
    address: farm.address,
    region: farm.region,
    district: farm.district,
    phone: farm.phone,
    email: farm.email,
    currency: farm.currency,
    timezone: farm.timezone,
  };
}
