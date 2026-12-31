# Stockroom Order Management

A multi-tenant order management API with a React frontend. Shops share the application and PostgreSQL database; API queries and writes are scoped to the authenticated user's shop.

## Setup

Requirements: Docker Compose and Node.js 22 or newer for local npm commands.

1. Copy `.env.example` to `.env`.
2. Replace `JWT_SECRET` in `.env` with a random value of at least 32 characters. Compose requires this variable and has no committed fallback. `.env` is ignored by Git.
3. From the repository root, start the app:

   ```powershell
   docker compose up --build
   ```

4. Open [http://localhost:8080](http://localhost:8080) and register a shop. The first account is its ADMIN. The API is available at `http://localhost:8080/api/`; nginx proxies requests without enabling CORS.

The API runs pending TypeORM migrations before listening. PostgreSQL data is kept in the Compose `postgres_data` volume. Do not use `docker compose down -v` unless you intend to remove that data.

## Roles

| Role | Capabilities |
| --- | --- |
| ADMIN | Create and deactivate MANAGER and CASHIER accounts; view products and orders. |
| MANAGER | Create and update products, price and stock; view products and orders. |
| CASHIER | View products, create orders and view order history. |

The frontend hides routes and controls by role. The backend guard and route decorators enforce permissions independently. Deactivated users are rejected even when they present an older token.

## API

All paths below are relative to `/api`.

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| POST | `/auth/register-shop` | Public | Create a shop and its ADMIN in one transaction. |
| POST | `/auth/login` | Public | Return `accessToken`, role and shop ID. |
| GET | `/users` | ADMIN | List employees in the current shop. |
| POST | `/users` | ADMIN | Create a MANAGER or CASHIER; password minimum is 12 characters. |
| PATCH | `/users/:id/deactivate` | ADMIN | Deactivate an employee in the current shop. |
| GET | `/products` | Any signed-in role | List products for the current shop. |
| GET | `/products/:id` | Any signed-in role | Read one product in the current shop. |
| POST | `/products` | MANAGER | Create a product with integer `priceCents` and nonnegative stock. |
| PATCH | `/products/:id` | MANAGER | Update SKU, name, `priceCents` or stock. |
| GET | `/orders` | Any signed-in role | List orders for the current shop. |
| GET | `/orders/:id` | Any signed-in role | Read an order in the current shop. |
| POST | `/orders` | CASHIER | Create an order; requires the `Idempotency-Key` header. |

Example order body:

```json
{
  "items": [
    { "productId": 12, "quantity": 2 }
  ]
}
```

## Six core concepts

1. **Authentication and role authorization.** `backend/src/auth.ts` hashes passwords, issues JWTs and reloads users for each authenticated request. `@Roles` and the global guard enforce active status and roles. Feature routes are in `backend/src/users.ts`, `backend/src/products.ts` and `backend/src/orders.ts`.
2. **Tenant isolation.** Controllers take `shopId` from the authenticated user. Services filter repositories and SQL by `shopId`; cross-shop IDs return 404. Composite foreign keys in `backend/src/entities.ts` and the baseline migration prevent cross-shop order references.
3. **Product catalog and integer money.** `backend/src/products.ts` validates nonnegative price and stock. Prices are stored as integer cents. The database enforces nonnegative values and per-shop SKU uniqueness.
4. **Transactional stock changes.** `backend/src/orders.ts` creates the order, items and stock changes in one transaction. It locks product rows in ID order and uses `UPDATE ... WHERE stock >= quantity`, so an insufficient item rolls back all changes.
5. **Order idempotency.** `POST /orders` requires a key unique per shop. A transaction advisory lock serializes concurrent requests. The stored request hash lets the same body return the original order and rejects a changed body with 422.
6. **Schema migrations.** `backend/src/migrations/BaselineSchema1767168000000.ts` creates the schema and idempotently adopts the former SQL schema. `backend/src/app.module.ts` runs pending migrations at startup; `synchronize` remains false. Applied migrations are not edited.

## Checks and development

Run each command from the named directory:

```powershell
# backend/
npm run lint
npm run lint:fix # optional auto-fix
npm run build
npm test -- --passWithNoTests
npm run test:e2e

# frontend/
npm run lint
npm run lint:fix # optional auto-fix
npm run build
```

The e2e runner starts only `api-test` and `db-test` from the `e2e` Compose profile. Its database uses tmpfs, and the runner injects a test-only JWT secret. It does not use or clear the app database volume.

## Postman

Import `postman/stockroom.postman_collection.json`. It defines `baseUrl`, token and ID variables and request tests for signup/login, role denials, tenant boundaries, catalog validation, transactional stock rollback, repeat and changed idempotency bodies, and insufficient stock. Run the collection in order. For a clean run, clear its collection variables first so registration uses a new run tag. Schema migration startup is verified separately with the fresh-database Compose check because migrations are not an HTTP endpoint.
