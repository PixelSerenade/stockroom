import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  ForeignKey,
  Index,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';

@Entity({ name: 'shops' })
export class Shop {
  @PrimaryGeneratedColumn('identity')
  id!: number;

  @Column({ type: 'varchar', length: 160 })
  name!: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}

@Entity({ name: 'users' })
@Index('uq_users_email_ci', { synchronize: false })
@ForeignKey(() => Shop, ['shopId'], ['id'], { name: 'fk_users_shop' })
@Unique('uq_users_shop_id_id', ['shopId', 'id'])
@Unique('uq_users_shop_email', ['shopId', 'email'])
@Check('ck_users_role', `role IN ('ADMIN', 'MANAGER', 'CASHIER')`)
export class User {
  @PrimaryGeneratedColumn('identity')
  id!: number;

  @Column({ name: 'shop_id', type: 'integer' })
  shopId!: number;

  @Column({ type: 'varchar', length: 320 })
  email!: string;

  @Column({ name: 'password_hash', type: 'varchar', length: 255 })
  passwordHash!: string;

  @Column({ type: 'varchar', length: 16 })
  role!: 'ADMIN' | 'MANAGER' | 'CASHIER';

  @Column({ type: 'boolean', default: true })
  active!: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}

@Entity({ name: 'products' })
@ForeignKey(() => Shop, ['shopId'], ['id'], { name: 'fk_products_shop' })
@Unique('uq_products_shop_id_id', ['shopId', 'id'])
@Unique('uq_products_shop_sku', ['shopId', 'sku'])
@Check('ck_products_price_cents', 'price_cents >= 0')
@Check('ck_products_stock', 'stock >= 0')
export class Product {
  @PrimaryGeneratedColumn('identity')
  id!: number;

  @Column({ name: 'shop_id', type: 'integer' })
  shopId!: number;

  @Column({ type: 'varchar', length: 128 })
  sku!: string;

  @Column({ type: 'varchar', length: 200 })
  name!: string;

  @Column({ name: 'price_cents', type: 'integer' })
  priceCents!: number;

  @Column({ type: 'integer', default: 0 })
  stock!: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}

@Entity({ name: 'orders' })
@ForeignKey(() => Shop, ['shopId'], ['id'], { name: 'fk_orders_shop' })
@ForeignKey(() => User, ['shopId', 'userId'], ['shopId', 'id'], { name: 'fk_orders_shop_user' })
@Unique('uq_orders_shop_id_id', ['shopId', 'id'])
@Unique('uq_orders_shop_idempotency_key', ['shopId', 'idempotencyKey'])
@Check('ck_orders_total_cents', 'total_cents >= 0')
@Check('ck_orders_request_hash', 'length(request_hash) = 64')
export class Order {
  @PrimaryGeneratedColumn('identity')
  id!: number;

  @Column({ name: 'shop_id', type: 'integer' })
  shopId!: number;

  @Column({ name: 'user_id', type: 'integer' })
  userId!: number;

  @Column({ name: 'idempotency_key', type: 'varchar', length: 200 })
  idempotencyKey!: string;

  @Column({ name: 'request_hash', type: 'char', length: 64 })
  requestHash!: string;

  @Column({ name: 'total_cents', type: 'integer' })
  totalCents!: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}

@Entity({ name: 'order_items' })
@ForeignKey(() => Order, ['shopId', 'orderId'], ['shopId', 'id'], { name: 'fk_order_items_shop_order' })
@ForeignKey(() => Product, ['shopId', 'productId'], ['shopId', 'id'], { name: 'fk_order_items_shop_product' })
@Unique('uq_order_items_shop_order_product', ['shopId', 'orderId', 'productId'])
@Check('ck_order_items_quantity', 'quantity > 0')
@Check('ck_order_items_unit_price_cents', 'unit_price_cents >= 0')
@Index('ix_order_items_shop_product', ['shopId', 'productId'])
export class OrderItem {
  @PrimaryGeneratedColumn('identity')
  id!: number;

  @Column({ name: 'shop_id', type: 'integer' })
  shopId!: number;

  @Column({ name: 'order_id', type: 'integer' })
  orderId!: number;

  @Column({ name: 'product_id', type: 'integer' })
  productId!: number;

  @Column({ type: 'integer' })
  quantity!: number;

  @Column({ name: 'unit_price_cents', type: 'integer' })
  unitPriceCents!: number;
}
