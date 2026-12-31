import { beforeAll, describe, expect, it } from '@jest/globals';
import request from 'supertest';

const apiUrl = 'http://127.0.0.1:3001';

describe('Orders against isolated PostgreSQL (e2e)', () => {
  const unique = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const password = 'order-test-password-123';
  let shopAId: number;
  let shopBId: number;
  let adminToken: string;
  let managerToken: string;
  let otherManagerToken: string;
  let cashierToken: string;
  let otherCashierToken: string;
  let stockedProductId: number;
  let emptyProductId: number;
  let lastProductId: number;
  let otherProductId: number;
  let repeatedOrderId: number;
  const stockedInitial = 10;

  beforeAll(async () => {
    const adminAEmail = `orders-admin-a-${unique}@example.test`;
    const adminBEmail = `orders-admin-b-${unique}@example.test`;
    const registrationA = await request(apiUrl)
      .post('/auth/register-shop')
      .send({ shopName: `Orders shop A ${unique}`, email: adminAEmail, password })
      .expect(201);
    shopAId = registrationA.body.shopId;
    const registrationB = await request(apiUrl)
      .post('/auth/register-shop')
      .send({ shopName: `Orders shop B ${unique}`, email: adminBEmail, password })
      .expect(201);
    shopBId = registrationB.body.shopId;

    const managerAEmail = `orders-manager-a-${unique}@example.test`;
    const managerBEmail = `orders-manager-b-${unique}@example.test`;
    const cashierAEmail = `orders-cashier-a-${unique}@example.test`;
    const cashierBEmail = `orders-cashier-b-${unique}@example.test`;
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
    await request(apiUrl)
      .post('/users')
      .set('Authorization', `Bearer ${registrationB.body.accessToken}`)
      .send({ email: cashierBEmail, password, role: 'CASHIER' })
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
    const otherCashierLogin = await request(apiUrl)
      .post('/auth/login')
      .send({ email: cashierBEmail, password })
      .expect(201);
    otherCashierToken = otherCashierLogin.body.accessToken;
    const otherManagerLogin = await request(apiUrl)
      .post('/auth/login')
      .send({ email: managerBEmail, password })
      .expect(201);
    otherManagerToken = otherManagerLogin.body.accessToken;

    const createShopAProduct = async (sku: string, stock: number, priceCents: number) => {
      const response = await request(apiUrl)
        .post('/products')
        .set('Authorization', `Bearer ${managerToken}`)
        .send({ sku, name: sku, stock, priceCents })
        .expect(201);
      return response.body.id as number;
    };
    stockedProductId = await createShopAProduct(`STOCKED-${unique}`, stockedInitial, 525);
    emptyProductId = await createShopAProduct(`EMPTY-${unique}`, 0, 99);
    lastProductId = await createShopAProduct(`LAST-${unique}`, 1, 300);

    const otherProduct = await request(apiUrl)
      .post('/products')
      .set('Authorization', `Bearer ${otherManagerToken}`)
      .send({ sku: `OTHER-${unique}`, name: 'Other product', stock: 2, priceCents: 700 })
      .expect(201);
    otherProductId = otherProduct.body.id;
  }, 30_000);

  it('allows CASHIER to create orders and rejects other roles', async () => {
    await request(apiUrl)
      .post('/orders')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('Idempotency-Key', `admin-${unique}`)
      .send({ items: [{ productId: stockedProductId, quantity: 1 }] })
      .expect(403);
    await request(apiUrl)
      .post('/orders')
      .set('Authorization', `Bearer ${managerToken}`)
      .set('Idempotency-Key', `manager-${unique}`)
      .send({ items: [{ productId: stockedProductId, quantity: 1 }] })
      .expect(403);
  });

  it('rolls back every change if one item lacks stock', async () => {
    await request(apiUrl)
      .post('/orders')
      .set('Authorization', `Bearer ${cashierToken}`)
      .set('Idempotency-Key', `rollback-${unique}`)
      .send({
        items: [
          { productId: emptyProductId, quantity: 1 },
          { productId: stockedProductId, quantity: 2 },
        ],
      })
      .expect(409);

    const product = await request(apiUrl)
      .get(`/products/${stockedProductId}`)
      .set('Authorization', `Bearer ${managerToken}`)
      .expect(200);
    expect(product.body.stock).toBe(stockedInitial);
    const orders = await request(apiUrl)
      .get('/orders')
      .set('Authorization', `Bearer ${cashierToken}`)
      .expect(200);
    expect(orders.body).toEqual([]);
  });

  it('returns the original order for a repeated key and body without reducing stock twice', async () => {
    const body = { items: [{ productId: stockedProductId, quantity: 2 }] };
    const first = await request(apiUrl)
      .post('/orders')
      .set('Authorization', `Bearer ${cashierToken}`)
      .set('Idempotency-Key', `repeat-${unique}`)
      .send(body)
      .expect(201);
    repeatedOrderId = first.body.id;
    expect(first.body.totalCents).toBe(1050);
    expect(first.body.items).toMatchObject([
      { productId: stockedProductId, quantity: 2, unitPriceCents: 525 },
    ]);

    const repeated = await request(apiUrl)
      .post('/orders')
      .set('Authorization', `Bearer ${cashierToken}`)
      .set('Idempotency-Key', `repeat-${unique}`)
      .send(body)
      .expect(201);
    expect(repeated.body.id).toBe(repeatedOrderId);
    expect(repeated.body.totalCents).toBe(1050);

    const product = await request(apiUrl)
      .get(`/products/${stockedProductId}`)
      .set('Authorization', `Bearer ${cashierToken}`)
      .expect(200);
    expect(product.body.stock).toBe(stockedInitial - 2);
  });

  it('returns 422 when the same key is reused with a different body', async () => {
    await request(apiUrl)
      .post('/orders')
      .set('Authorization', `Bearer ${cashierToken}`)
      .set('Idempotency-Key', `repeat-${unique}`)
      .send({ items: [{ productId: stockedProductId, quantity: 1 }] })
      .expect(422);

    const product = await request(apiUrl)
      .get(`/products/${stockedProductId}`)
      .set('Authorization', `Bearer ${cashierToken}`)
      .expect(200);
    expect(product.body.stock).toBe(stockedInitial - 2);
  });

  it('handles two simultaneous identical requests as one order', async () => {
    const body = { items: [{ productId: stockedProductId, quantity: 1 }] };
    const send = () =>
      request(apiUrl)
        .post('/orders')
        .set('Authorization', `Bearer ${cashierToken}`)
        .set('Idempotency-Key', `simultaneous-${unique}`)
        .send(body);
    const results = await Promise.all([send(), send()]);
    expect(results.map((result) => result.status)).toEqual([201, 201]);
    expect(results[0].body.id).toBe(results[1].body.id);

    const product = await request(apiUrl)
      .get(`/products/${stockedProductId}`)
      .set('Authorization', `Bearer ${cashierToken}`)
      .expect(200);
    expect(product.body.stock).toBe(stockedInitial - 3);
  });

  it('allows only one of two orders competing for the last unit', async () => {
    const send = (key: string) =>
      request(apiUrl)
        .post('/orders')
        .set('Authorization', `Bearer ${cashierToken}`)
        .set('Idempotency-Key', key)
        .send({ items: [{ productId: lastProductId, quantity: 1 }] });
    const results = await Promise.all([
      send(`last-a-${unique}`),
      send(`last-b-${unique}`),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([201, 409]);

    const product = await request(apiUrl)
      .get(`/products/${lastProductId}`)
      .set('Authorization', `Bearer ${cashierToken}`)
      .expect(200);
    expect(product.body.stock).toBe(0);
  });

  it('scopes order reads and product lookups to the authenticated shop', async () => {
    expect(shopBId).not.toBe(shopAId);
    await request(apiUrl)
      .get(`/orders/${repeatedOrderId}`)
      .set('Authorization', `Bearer ${otherCashierToken}`)
      .expect(404);
    await request(apiUrl)
      .get(`/products/${stockedProductId}`)
      .set('Authorization', `Bearer ${otherCashierToken}`)
      .expect(404);
    await request(apiUrl)
      .post('/orders')
      .set('Authorization', `Bearer ${otherCashierToken}`)
      .set('Idempotency-Key', `cross-product-${unique}`)
      .send({ items: [{ productId: stockedProductId, quantity: 1 }] })
      .expect(404);

    for (const token of [adminToken, managerToken, cashierToken]) {
      const shopAOrders = await request(apiUrl)
        .get('/orders')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(shopAOrders.body.every((order: { shopId: number }) => order.shopId === shopAId)).toBe(true);
      expect(shopAOrders.body.some((order: { id: number }) => order.id === repeatedOrderId)).toBe(true);
    }
    const shopBOrders = await request(apiUrl)
      .get('/orders')
      .set('Authorization', `Bearer ${otherCashierToken}`)
      .expect(200);
    expect(shopBOrders.body.every((order: { shopId: number }) => order.shopId === shopBId)).toBe(true);
    expect(shopBOrders.body).toEqual([]);
    expect(otherProductId).toBeGreaterThan(0);
  });
});
