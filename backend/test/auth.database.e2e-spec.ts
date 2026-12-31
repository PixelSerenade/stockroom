import { beforeAll, describe, expect, it } from '@jest/globals';
import request from 'supertest';

const apiUrl = 'http://127.0.0.1:3001';

describe('Authentication against PostgreSQL (e2e)', () => {
  const unique = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const password = 'real-database-password-123';
  const adminEmail = `admin-${unique}@example.test`;
  const managerEmail = `manager-${unique}@example.test`;
  const cashierEmail = `cashier-${unique}@example.test`;
  let shopAId: number;
  let shopBId: number;
  let adminToken: string;
  let otherAdminToken: string;
  let managerToken: string;
  let cashierToken: string;
  let managerId: number;
  let cashierId: number;
  let otherCashierId: number;

  beforeAll(async () => {
    const registration = await request(apiUrl)
      .post('/auth/register-shop')
      .send({ shopName: `E2E shop ${unique}`, email: adminEmail, password })
      .expect(201);
    shopAId = registration.body.shopId;

    const otherRegistration = await request(apiUrl)
      .post('/auth/register-shop')
      .send({
        shopName: `Other E2E shop ${unique}`,
        email: `other-admin-${unique}@example.test`,
        password,
      })
      .expect(201);
    shopBId = otherRegistration.body.shopId;

    const adminLogin = await request(apiUrl)
      .post('/auth/login')
      .send({ email: adminEmail, password })
      .expect(201);
    adminToken = adminLogin.body.accessToken;
    const otherAdminLogin = await request(apiUrl)
      .post('/auth/login')
      .send({ email: `other-admin-${unique}@example.test`, password })
      .expect(201);
    otherAdminToken = otherAdminLogin.body.accessToken;

    const manager = await request(apiUrl)
      .post('/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ email: managerEmail, password, role: 'MANAGER' })
      .expect(201);
    managerId = manager.body.id;
    const cashier = await request(apiUrl)
      .post('/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ email: cashierEmail, password, role: 'CASHIER' })
      .expect(201);
    cashierId = cashier.body.id;
    const otherCashier = await request(apiUrl)
      .post('/users')
      .set('Authorization', `Bearer ${otherAdminToken}`)
      .send({ email: `other-cashier-${unique}@example.test`, password, role: 'CASHIER' })
      .expect(201);
    otherCashierId = otherCashier.body.id;

    const managerLogin = await request(apiUrl)
      .post('/auth/login')
      .send({ email: managerEmail, password })
      .expect(201);
    managerToken = managerLogin.body.accessToken;
    const cashierLogin = await request(apiUrl)
      .post('/auth/login')
      .send({ email: cashierEmail, password })
      .expect(201);
    cashierToken = cashierLogin.body.accessToken;
  });

  it('returns the user role on login and rejects a wrong password', async () => {
    const login = await request(apiUrl)
      .post('/auth/login')
      .send({ email: adminEmail, password })
      .expect(201);
    expect(login.body).toMatchObject({ role: 'ADMIN', shopId: shopAId });
    expect(login.body.accessToken).toEqual(expect.any(String));

    await request(apiUrl)
      .post('/auth/login')
      .send({ email: adminEmail, password: 'wrong-password-123' })
      .expect(401);
  });

  it('lets ADMIN list only their shop users without exposing password hashes', async () => {
    const listed = await request(apiUrl)
      .get('/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(listed.body.map((user: { id: number }) => user.id)).toEqual(
      expect.arrayContaining([managerId, cashierId]),
    );
    expect(listed.body.every((user: { shopId: number }) => user.shopId === shopAId)).toBe(true);
    expect(listed.body.every((user: { passwordHash?: string }) => !user.passwordHash)).toBe(true);
    expect(listed.body.some((user: { id: number }) => user.id === otherCashierId)).toBe(false);
  });

  it('returns 409 for case-insensitive duplicate email across shops', async () => {
    await request(apiUrl)
      .post('/users')
      .set('Authorization', `Bearer ${otherAdminToken}`)
      .send({ email: adminEmail.toUpperCase(), password, role: 'MANAGER' })
      .expect(409);
    await request(apiUrl)
      .post('/auth/register-shop')
      .send({ shopName: `Duplicate shop ${unique}`, email: adminEmail.toUpperCase(), password })
      .expect(409);
  });

  it('returns 403 when a MANAGER attempts employee management', async () => {
    await request(apiUrl)
      .get('/users')
      .set('Authorization', `Bearer ${managerToken}`)
      .expect(403);
  });

  it('returns 403 when a CASHIER attempts employee management', async () => {
    await request(apiUrl)
      .post('/users')
      .set('Authorization', `Bearer ${cashierToken}`)
      .send({ email: `cashier-created-${unique}@example.test`, password, role: 'CASHIER' })
      .expect(403);
  });

  it('returns 404 when Shop A tries to deactivate Shop B user', async () => {
    expect(shopBId).not.toBe(shopAId);
    await request(apiUrl)
      .patch(`/users/${otherCashierId}/deactivate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(404);
  });

  it('rejects a deactivated user old token with 401', async () => {
    await request(apiUrl)
      .patch(`/users/${managerId}/deactivate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)
      .expect((response) => expect(response.body.active).toBe(false));
    await request(apiUrl)
      .get('/users')
      .set('Authorization', `Bearer ${managerToken}`)
      .expect(401);
    await request(apiUrl)
      .post('/auth/login')
      .send({ email: managerEmail, password })
      .expect(401);
  });
});
