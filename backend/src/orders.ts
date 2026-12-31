import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Headers,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectDataSource, TypeOrmModule } from '@nestjs/typeorm';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsInt,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { createHash } from 'node:crypto';
import { DataSource, EntityManager, In } from 'typeorm';
import { CurrentUser, Roles } from './auth.js';
import type { AuthenticatedUser } from './auth.js';
import { Order, OrderItem } from './entities.js';

const MAX_INTEGER = 2_147_483_647;

export class CreateOrderItemDto {
  @IsInt()
  @Min(1)
  @Max(MAX_INTEGER)
  productId!: number;

  @IsInt()
  @Min(1)
  @Max(MAX_INTEGER)
  quantity!: number;
}

export class CreateOrderDto {
  @Type(() => CreateOrderItemDto)
  @ValidateNested({ each: true })
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  items!: CreateOrderItemDto[];
}

type OrderDetails = Order & { items: OrderItem[] };

@Injectable()
export class OrdersService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async list(shopId: number): Promise<OrderDetails[]> {
    const orders = await this.dataSource.getRepository(Order).find({
      where: { shopId },
      order: { id: 'DESC' },
    });
    const orderIds = orders.map((order) => order.id);
    if (orderIds.length === 0) return [];

    const items = await this.dataSource.getRepository(OrderItem).find({
      where: { shopId, orderId: In(orderIds) },
      order: { orderId: 'ASC', productId: 'ASC' },
    });
    const groupedItems = new Map<number, OrderItem[]>();
    for (const item of items) {
      const group = groupedItems.get(item.orderId) ?? [];
      group.push(item);
      groupedItems.set(item.orderId, group);
    }
    return orders.map((order) => ({ ...order, items: groupedItems.get(order.id) ?? [] }));
  }

  async get(shopId: number, id: number): Promise<OrderDetails> {
    const order = await this.dataSource.getRepository(Order).findOne({ where: { id, shopId } });
    if (!order) throw new NotFoundException();
    const items = await this.dataSource.getRepository(OrderItem).find({
      where: { shopId, orderId: id },
      order: { productId: 'ASC' },
    });
    return { ...order, items };
  }

  async create(
    user: AuthenticatedUser,
    idempotencyHeader: string | undefined,
    dto: CreateOrderDto,
  ): Promise<OrderDetails> {
    const idempotencyKey = idempotencyHeader?.trim();
    if (!idempotencyKey || idempotencyKey.length > 200) {
      throw new BadRequestException('Idempotency-Key is required and must be at most 200 characters');
    }

    const uniqueProductIds = new Set(dto.items.map((item) => item.productId));
    if (uniqueProductIds.size !== dto.items.length) {
      throw new BadRequestException('Each product may appear only once in an order');
    }
    const requestHash = createHash('sha256').update(JSON.stringify(dto.items)).digest('hex');

    return this.dataSource.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock($1::integer, hashtext($2))', [
        user.shopId,
        idempotencyKey,
      ]);
      const orderRepository = manager.getRepository(Order);
      const itemRepository = manager.getRepository(OrderItem);
      const existing = await orderRepository.findOne({
        where: { shopId: user.shopId, idempotencyKey },
      });
      if (existing) {
        if (existing.requestHash !== requestHash) {
          throw new UnprocessableEntityException('Idempotency-Key was already used with a different body');
        }
        return this.loadDetails(manager, existing);
      }

      const sortedItems = [...dto.items].sort((a, b) => a.productId - b.productId);
      const productIds = sortedItems.map((item) => item.productId);
      const products = (await manager.query(
        `SELECT id, price_cents, stock
         FROM products
         WHERE shop_id = $1 AND id = ANY($2::integer[])
         ORDER BY id
         FOR UPDATE`,
        [user.shopId, productIds],
      )) as Array<{ id: number; price_cents: number; stock: number }>;
      if (products.length !== sortedItems.length) throw new NotFoundException();

      const productsById = new Map(products.map((product) => [product.id, product]));
      let totalCents = 0n;
      for (const item of sortedItems) {
        const product = productsById.get(item.productId);
        if (!product) throw new NotFoundException();
        totalCents += BigInt(product.price_cents) * BigInt(item.quantity);
      }
      if (totalCents > BigInt(MAX_INTEGER)) {
        throw new BadRequestException('Order total exceeds the supported cents range');
      }

      for (const item of sortedItems) {
        const updateResult = (await manager.query(
          `UPDATE products
           SET stock = stock - $3
           WHERE shop_id = $1 AND id = $2 AND stock >= $3
           RETURNING id`,
          [user.shopId, item.productId, item.quantity],
        )) as [Array<{ id: number }>, number];
        if (updateResult[1] !== 1) {
          throw new ConflictException(`Insufficient stock for product ${item.productId}`);
        }
      }

      const order = await orderRepository.save(
        orderRepository.create({
          shopId: user.shopId,
          userId: user.id,
          idempotencyKey,
          requestHash,
          totalCents: Number(totalCents),
        }),
      );
      const orderItems = sortedItems.map((item) => {
        const product = productsById.get(item.productId)!;
        return itemRepository.create({
          shopId: user.shopId,
          orderId: order.id,
          productId: item.productId,
          quantity: item.quantity,
          unitPriceCents: product.price_cents,
        });
      });
      const savedItems = await itemRepository.save(orderItems);
      return { ...order, items: savedItems };
    });
  }

  private async loadDetails(manager: EntityManager, order: Order): Promise<OrderDetails> {
    const items = await manager.getRepository(OrderItem).find({
      where: { shopId: order.shopId, orderId: order.id },
      order: { productId: 'ASC' },
    });
    return { ...order, items };
  }
}

@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.ordersService.list(user.shopId);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseIntPipe) id: number) {
    return this.ordersService.get(user.shopId, id);
  }

  @Post()
  @Roles('CASHIER')
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() dto: CreateOrderDto,
  ) {
    return this.ordersService.create(user, idempotencyKey, dto);
  }
}

@Module({
  imports: [TypeOrmModule.forFeature([Order, OrderItem])],
  controllers: [OrdersController],
  providers: [OrdersService],
})
export class OrdersModule {}
