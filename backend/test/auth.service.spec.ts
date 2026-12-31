import { JwtService } from '@nestjs/jwt';
import { describe, expect, it, jest } from '@jest/globals';
import * as bcrypt from 'bcryptjs';
import { AuthService } from '../src/auth.js';
import { Shop } from '../src/entities.js';

describe('AuthService', () => {
  it('creates the shop and ADMIN in one transaction and hashes the password', async () => {
    const shops = {
      create: jest.fn((data) => data),
      save: jest.fn(async (data) => ({ id: 11, ...data })),
    };
    const users = {
      create: jest.fn((data) => data),
      save: jest.fn(async (data) => ({ id: 22, ...data })),
      find: jest.fn(),
    };
    const transaction = jest.fn(async (callback) =>
      callback({ getRepository: (entity) => (entity === Shop ? shops : users) }),
    );
    const service = new AuthService(
      { transaction } as never,
      users as never,
      new JwtService({ secret: 'a-test-secret-that-is-at-least-32-chars' }),
    );

    const result = await service.registerShop({
      shopName: 'Corner Shop',
      email: 'OWNER@EXAMPLE.COM',
      password: 'strong-password-123',
    });

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(shops.save).toHaveBeenCalledWith({ name: 'Corner Shop' });
    const savedUser = users.save.mock.calls[0][0];
    expect(savedUser).toMatchObject({ shopId: 11, email: 'owner@example.com', role: 'ADMIN' });
    expect(savedUser.passwordHash).not.toBe('strong-password-123');
    await expect(bcrypt.compare('strong-password-123', savedUser.passwordHash)).resolves.toBe(true);
    expect(result.role).toBe('ADMIN');
    expect(result.shopId).toBe(11);
    expect(result.accessToken).toEqual(expect.any(String));
  });
});
