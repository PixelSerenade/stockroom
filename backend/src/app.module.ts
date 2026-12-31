import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { fileURLToPath } from 'node:url';
import { Order, OrderItem, Product, Shop, User } from './entities.js';
import { AuthModule } from './auth.js';
import { UsersModule } from './users.js';
import { ProductsModule } from './products.js';
import { OrdersModule } from './orders.js';

@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'postgres',
      host: process.env.DB_HOST ?? 'localhost',
      port: Number(process.env.DB_PORT ?? 5432),
      username: process.env.DB_USER ?? 'shop',
      password: process.env.DB_PASSWORD ?? 'shop',
      database: process.env.DB_NAME ?? 'shop',
      autoLoadEntities: true,
      migrations: [fileURLToPath(new URL('./migrations/*{.js,.ts}', import.meta.url))],
      migrationsTableName: 'typeorm_migrations',
      migrationsRun: true,
      synchronize: false,
    }),
    TypeOrmModule.forFeature([Shop, User, Product, Order, OrderItem]),
    AuthModule,
    UsersModule,
    ProductsModule,
    OrdersModule,
  ],
})
export class AppModule {}
