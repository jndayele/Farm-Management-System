import { UserRole } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { toPublicFarm, toPublicUser } from '../../../src/utils/serializers.js';

describe('serializers', () => {
  it('toPublicUser returns only allowlisted fields and omits sensitive fields', () => {
    const now = new Date('2026-12-24T00:00:00.000Z');
    const rawUser = {
      id: '018f5c72-6c7a-7c33-9f2c-1d9a2c4f8a10',
      farmId: '018f5c72-6c7a-7c33-9f2c-1d9a2c4f8a00',
      email: 'ama@example.com',
      passwordHash: '$argon2id$secret-hash',
      firstName: 'Ama',
      lastName: 'Mensah',
      phone: '+233201234567',
      role: UserRole.OWNER,
      isActive: true,
      emailNotificationsEnabled: true,
      failedLoginAttempts: 3,
      lockedUntil: now,
      lastLoginAt: now,
      passwordChangedAt: now,
      createdAt: now,
      updatedAt: now,
    };

    const result = toPublicUser(rawUser);

    expect(result).toEqual({
      id: rawUser.id,
      email: rawUser.email,
      firstName: rawUser.firstName,
      lastName: rawUser.lastName,
      phone: rawUser.phone,
      role: rawUser.role,
      isActive: rawUser.isActive,
      emailNotificationsEnabled: rawUser.emailNotificationsEnabled,
      lastLoginAt: rawUser.lastLoginAt,
      createdAt: rawUser.createdAt,
    });
    expect(result).not.toHaveProperty('passwordHash');
    expect(result).not.toHaveProperty('failedLoginAttempts');
    expect(result).not.toHaveProperty('lockedUntil');
    expect(result).not.toHaveProperty('passwordChangedAt');
    expect(result).not.toHaveProperty('farmId');
    expect(result).not.toHaveProperty('updatedAt');
  });

  it('toPublicFarm returns only allowlisted farm fields', () => {
    const now = new Date('2026-12-24T00:00:00.000Z');
    const rawFarm = {
      id: '018f5c72-6c7a-7c33-9f2c-1d9a2c4f8a00',
      name: 'Accra Valley Farm',
      description: 'Mixed crop and poultry farm',
      address: 'PO Box 123',
      region: 'Greater Accra',
      district: 'Ga East',
      phone: '+233201234567',
      email: 'info@example.com',
      currency: 'GHS',
      timezone: 'Africa/Accra',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };

    const result = toPublicFarm(rawFarm);

    expect(result).toEqual({
      id: rawFarm.id,
      name: rawFarm.name,
      description: rawFarm.description,
      address: rawFarm.address,
      region: rawFarm.region,
      district: rawFarm.district,
      phone: rawFarm.phone,
      email: rawFarm.email,
      currency: rawFarm.currency,
      timezone: rawFarm.timezone,
    });
    expect(result).not.toHaveProperty('isActive');
    expect(result).not.toHaveProperty('createdAt');
    expect(result).not.toHaveProperty('updatedAt');
  });
});
