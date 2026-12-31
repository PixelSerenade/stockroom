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
import { IsEmail, IsEnum, IsString, Length, MaxLength } from 'class-validator';
import * as bcrypt from 'bcryptjs';
import { QueryFailedError, Repository } from 'typeorm';
import { CurrentUser, Roles } from './auth.js';
import type { AuthenticatedUser } from './auth.js';
import { User } from './entities.js';

const employeeRoles = { MANAGER: 'MANAGER', CASHIER: 'CASHIER' } as const;
type EmployeeRole = keyof typeof employeeRoles;

export class CreateEmployeeDto {
  @IsEmail()
  @MaxLength(320)
  email!: string;

  @IsString()
  @Length(12, 72)
  password!: string;

  @IsEnum(employeeRoles)
  role!: EmployeeRole;
}

type PublicUser = Pick<User, 'id' | 'shopId' | 'email' | 'role' | 'active' | 'createdAt'>;

function toPublicUser(user: User): PublicUser {
  return {
    id: user.id,
    shopId: user.shopId,
    email: user.email,
    role: user.role,
    active: user.active,
    createdAt: user.createdAt,
  };
}

@Injectable()
export class UsersService {
  constructor(@InjectRepository(User) private readonly users: Repository<User>) {}

  async list(shopId: number): Promise<PublicUser[]> {
    const users = await this.users.find({ where: { shopId }, order: { id: 'ASC' } });
    return users.map(toPublicUser);
  }

  async create(shopId: number, dto: CreateEmployeeDto): Promise<PublicUser> {
    if (Buffer.byteLength(dto.password, 'utf8') > 72) {
      throw new BadRequestException('Password must be at most 72 UTF-8 bytes');
    }

    const passwordHash = await bcrypt.hash(dto.password, 12);
    try {
      const user = await this.users.save(
        this.users.create({
          shopId,
          email: dto.email.trim().toLowerCase(),
          passwordHash,
          role: dto.role,
          active: true,
        }),
      );
      return toPublicUser(user);
    } catch (error) {
      if (
        error instanceof QueryFailedError &&
        (error.driverError as { code?: string }).code === '23505'
      ) {
        throw new ConflictException('Email already exists');
      }
      throw error;
    }
  }

  async deactivate(shopId: number, id: number): Promise<PublicUser> {
    const user = await this.users.findOne({ where: { id, shopId } });
    if (!user) throw new NotFoundException();

    user.active = false;
    const saved = await this.users.save(user);
    return toPublicUser(saved);
  }
}

@Controller('users')
@Roles('ADMIN')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.usersService.list(user.shopId);
  }

  @Post()
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateEmployeeDto) {
    return this.usersService.create(user.shopId, dto);
  }

  @Patch(':id/deactivate')
  deactivate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.usersService.deactivate(user.shopId, id);
  }
}

@Module({
  imports: [TypeOrmModule.forFeature([User])],
  controllers: [UsersController],
  providers: [UsersService],
})
export class UsersModule {}
