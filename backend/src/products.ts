import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import {
  IsInt,
  IsString,
  Length,
  Max,
  Min,
  ValidateIf as ValidateWhenDefined,
} from 'class-validator';
import { QueryFailedError, Repository } from 'typeorm';
import { CurrentUser, Roles } from './auth.js';
import type { AuthenticatedUser } from './auth.js';
import { Product } from './entities.js';

const MAX_INTEGER = 2_147_483_647;

export class CreateProductDto {
  @IsString()
  @Length(1, 128)
  sku!: string;

  @IsString()
  @Length(1, 200)
  name!: string;

  @IsInt()
  @Min(0)
  @Max(MAX_INTEGER)
  priceCents!: number;

  @IsInt()
  @Min(0)
  @Max(MAX_INTEGER)
  stock!: number;
}

export class UpdateProductDto {
  @ValidateWhenDefined((_object, value) => value !== undefined)
  @IsString()
  @Length(1, 128)
  sku?: string;

  @ValidateWhenDefined((_object, value) => value !== undefined)
  @IsString()
  @Length(1, 200)
  name?: string;

  @ValidateWhenDefined((_object, value) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(MAX_INTEGER)
  priceCents?: number;

  @ValidateWhenDefined((_object, value) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(MAX_INTEGER)
  stock?: number;
}

type ProductResponse = Pick<
  Product,
  'id' | 'shopId' | 'sku' | 'name' | 'priceCents' | 'stock' | 'createdAt'
>;

function toProductResponse(product: Product): ProductResponse {
  return {
    id: product.id,
    shopId: product.shopId,
    sku: product.sku,
    name: product.name,
    priceCents: product.priceCents,
    stock: product.stock,
    createdAt: product.createdAt,
  };
}

@Injectable()
export class ProductsService {
  constructor(@InjectRepository(Product) private readonly products: Repository<Product>) {}

  async list(shopId: number): Promise<ProductResponse[]> {
    const products = await this.products.find({ where: { shopId }, order: { id: 'ASC' } });
    return products.map(toProductResponse);
  }

  async get(shopId: number, id: number): Promise<ProductResponse> {
    const product = await this.products.findOne({ where: { id, shopId } });
    if (!product) throw new NotFoundException();
    return toProductResponse(product);
  }

  async create(shopId: number, dto: CreateProductDto): Promise<ProductResponse> {
    try {
      const product = await this.products.save(
        this.products.create({
          shopId,
          sku: dto.sku.trim(),
          name: dto.name.trim(),
          priceCents: dto.priceCents,
          stock: dto.stock,
        }),
      );
      return toProductResponse(product);
    } catch (error) {
      this.throwSkuConflict(error);
      throw error;
    }
  }

  async update(shopId: number, id: number, dto: UpdateProductDto): Promise<ProductResponse> {
    if (Object.keys(dto).length === 0) {
      throw new BadRequestException('At least one product field is required');
    }
    const product = await this.products.findOne({ where: { id, shopId } });
    if (!product) throw new NotFoundException();

    if (dto.sku !== undefined) product.sku = dto.sku.trim();
    if (dto.name !== undefined) product.name = dto.name.trim();
    if (dto.priceCents !== undefined) product.priceCents = dto.priceCents;
    if (dto.stock !== undefined) product.stock = dto.stock;

    try {
      return toProductResponse(await this.products.save(product));
    } catch (error) {
      this.throwSkuConflict(error);
      throw error;
    }
  }

  private throwSkuConflict(error: unknown): void {
    if (
      error instanceof QueryFailedError &&
      (error.driverError as { code?: string; constraint?: string }).code === '23505' &&
      (error.driverError as { constraint?: string }).constraint === 'uq_products_shop_sku'
    ) {
      throw new ConflictException('SKU already exists in this shop');
    }
  }
}

@Controller('products')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.productsService.list(user.shopId);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseIntPipe) id: number) {
    return this.productsService.get(user.shopId, id);
  }

  @Post()
  @Roles('MANAGER')
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateProductDto) {
    return this.productsService.create(user.shopId, dto);
  }

  @Patch(':id')
  @Roles('MANAGER')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateProductDto,
  ) {
    return this.productsService.update(user.shopId, id, dto);
  }
}

@Module({
  imports: [TypeOrmModule.forFeature([Product])],
  controllers: [ProductsController],
  providers: [ProductsService],
})
export class ProductsModule {}
