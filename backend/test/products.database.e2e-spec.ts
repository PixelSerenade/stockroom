import { beforeAll, describe, expect, it } from '@jest/globals';
import request from 'supertest';

const apiUrl = 'http://127.0.0.1:3001';

describe('Products against isolated PostgreSQL (e2e)', () => {
  const unique = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const password = 'product-test-password-123';
  let shopAId: number;
  let shopBId: number;
  let adminToken: string;
  let managerToken: string;
  let cashierToken: string;
  let otherManagerToken: string;
  let productAId: number;
  let productBId: number;
  const sharedSku = `SHARED-${unique}`;

  beforeAll(async () => {
    const adminAEmail = `product-admin-a-${unique}@example.test`;
    const adminBEmail = `product-admin-b-${unique}@example.test`;
    const registrationA = await request(apiUrl)
      .post('/auth/register-shop')
      .send({ shopName: `Product shop A ${unique}`, email: adminAEmail, password })
      .expect(201);
    shopAId = registrationA.body.shopId;
    const registrationB = await request(apiUrl)
      .post('/auth/register-shop')
      .send({ shopName: `Product shop B ${unique}`, email: adminBEmail, password })
      .expect(201);
    shopBId = registrationB.body.shopId;

    const managerAEmail = `product-manager-a-${unique}@example.test`;
    const cashierAEmail = `product-cashier-a-${unique}@example.test`;
    const managerBEmail = `product-manager-b-${unique}@example.test`;
    await request(apiUrl)
      .post('/users')
      .set('Authorization', `Bearer ${registrationA.body.accessToken}`)
      .send({ email: managerAEmail, password, role: 'MANAGER' })
      .expect(201);
    await request(apiUrl)
      .post('/users')
      .set('Authorization', `Bearer ${registrationA.body.accessToken}`)
      .send({ email: cashierAEmail, password, role: 'CASHIER' })
      .expect(201);
    await request(apiUrl)
      .post('/users')
      .set('Authorization', `Bearer ${registrationB.body.accessToken}`)
      .send({ email: managerBEmail, password, role: 'MANAGER' })
      .expect(201);

    const adminLogin = await request(apiUrl)
      .post('/auth/login')
      .send({ email: adminAEmail, password })
      .expect(201);
    adminToken = adminLogin.body.accessToken;
    const managerLogin = await request(apiUrl)
      .post('/auth/login')
      .send({ email: managerAEmail, password })
      .expect(201);
    managerToken = managerLogin.body.accessToken;
    const cashierLogin = await request(apiUrl)
      .post('/auth/login')
      .send({ email: cashierAEmail, password })
      .expect(201);
    cashierToken = cashierLogin.body.accessToken;
    const otherManagerLogin = await request(apiUrl)
      .post('/auth/login')
      .send({ email: managerBEmail, password })
      .expect(201);
    otherManagerToken = otherManagerLogin.body.accessToken;
  });

  it('lets MANAGER create and update product details, price cents, and stock', async () => {
    const created = await request(apiUrl)
      .post('/products')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ sku: sharedSku, name: 'Widget', priceCents: 1250, stock: 8 })
      .expect(201);
    productAId = created.body.id;
    expect(created.body).toMatchObject({
      shopId: shopAId,
      sku: sharedSku,
      priceCents: 1250,
      stock: 8,
    });

    const updated = await request(apiUrl)
      .patch(`/products/${productAId}`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ name: 'Updated widget', priceCents: 1799, stock: 4 })
      .expect(200);
    expect(updated.body).toMatchObject({
      id: productAId,
      shopId: shopAId,
      name: 'Updated widget',
      priceCents: 1799,
      stock: 4,
    });
  });

  it('rejects negative cents or stock, rejects same-shop duplicate SKU, and allows it in another shop', async () => {
    await request(apiUrl)
      .post('/products')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ sku: `NEG-PRICE-${unique}`, name: 'Invalid price', priceCents: -1, stock: 0 })
      .expect(400);
    await request(apiUrl)
      .post('/products')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ sku: `NEG-STOCK-${unique}`, name: 'Invalid stock', priceCents: 0, stock: -1 })
      .expect(400);
    await request(apiUrl)
      .post('/products')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ sku: sharedSku, name: 'Duplicate widget', priceCents: 100, stock: 1 })
      .expect(409);

    const otherShopProduct = await request(apiUrl)
      .post('/products')
      .set('Authorization', `Bearer ${otherManagerToken}`)
      .send({ sku: sharedSku, name: 'Other shop widget', priceCents: 2250, stock: 2 })
      .expect(201);
    productBId = otherShopProduct.body.id;
    expect(otherShopProduct.body.shopId).toBe(shopBId);
    expect(productBId).not.toBe(productAId);
  });

  it('lets every role view its shop products and returns 404 across shops', async () => {
    for (const token of [adminToken, managerToken, cashierToken]) {
      const listed = await request(apiUrl)
        .get('/products')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(listed.body.some((product: { id: number }) => product.id === productAId)).toBe(true);
      expect(listed.body.every((product: { shopId: number }) => product.shopId === shopAId)).toBe(true);
      await request(apiUrl)
        .get(`/products/${productAId}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
    }
    await request(apiUrl)
      .get(`/products/${productAId}`)
      .set('Authorization', `Bearer ${otherManagerToken}`)
      .expect(404);
    const otherShopList = await request(apiUrl)
      .get('/products')
      .set('Authorization', `Bearer ${otherManagerToken}`)
      .expect(200);
    expect(otherShopList.body.map((product: { id: number }) => product.id)).toEqual([productBId]);
  });

  it('blocks ADMIN and CASHIER from creating or updating products', async () => {
    const createProduct = {
      sku: `ROLE-CHECK-${unique}`,
      name: 'Blocked product',
      priceCents: 100,
      stock: 1,
    };
    await request(apiUrl)
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(createProduct)
      .expect(403);
    await request(apiUrl)
      .post('/products')
      .set('Authorization', `Bearer ${cashierToken}`)
      .send(createProduct)
      .expect(403);
    await request(apiUrl)
      .patch(`/products/${productAId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ stock: 99 })
      .expect(403);
    await request(apiUrl)
      .patch(`/products/${productAId}`)
      .set('Authorization', `Bearer ${cashierToken}`)
      .send({ stock: 99 })
      .expect(403);
  });
});
