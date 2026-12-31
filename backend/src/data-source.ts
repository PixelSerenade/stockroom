import 'reflect-metadata';
import { fileURLToPath } from 'node:url';
import { DataSource } from 'typeorm';
import { Order, OrderItem, Product, Shop, User } from './entities.js';

const dataSource = new DataSource({
  type: 'postgres',
  host: process.env.DB_HOST ?? 'localhost',
  port: Number(process.env.DB_PORT ?? 5432),
  username: process.env.DB_USER ?? 'shop',
  password: process.env.DB_PASSWORD ?? 'shop',
  database: process.env.DB_NAME ?? 'shop',
  entities: [Shop, User, Product, Order, OrderItem],
  migrations: [fileURLToPath(new URL('./migrations/*{.js,.ts}', import.meta.url))],
  migrationsTableName: 'typeorm_migrations',
  synchronize: false,
});

export default dataSource;
