import {
  Body,
  BadRequestException,
  CanActivate,
  ConflictException,
  Controller,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Module,
  SetMetadata,
  UnauthorizedException,
  Post,
} from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { InjectDataSource, InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import { IsEmail, IsString, Length, MaxLength } from 'class-validator';
import { DataSource, QueryFailedError, Repository } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import { Shop, User } from './entities.js';

export type UserRole = 'ADMIN' | 'MANAGER' | 'CASHIER';

export interface AuthenticatedUser {
  id: number;
  shopId: number;
  role: UserRole;
}

export class RegisterShopDto {
  @IsString()
  @Length(1, 160)
  shopName!: string;

  @IsEmail()
  @MaxLength(320)
  email!: string;

  @IsString()
  @Length(12, 72)
  password!: string;
}

export class LoginDto {
  @IsEmail()
  @MaxLength(320)
  email!: string;

  @IsString()
  @Length(1, 72)
  password!: string;
}

const ROLES_KEY = 'roles';
const IS_PUBLIC_KEY = 'isPublic';

export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthenticatedUser =>
    context.switchToHttp().getRequest().user,
);

@Injectable()
export class AuthService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly jwtService: JwtService,
  ) {}

  async registerShop(dto: RegisterShopDto) {
    if (Buffer.byteLength(dto.password, 'utf8') > 72) {
      throw new BadRequestException('Password must be at most 72 UTF-8 bytes');
    }

    const email = dto.email.trim().toLowerCase();
    const passwordHash = await bcrypt.hash(dto.password, 12);
    let created: { shop: Shop; user: User };
    try {
      created = await this.dataSource.transaction(async (manager) => {
        const shops = manager.getRepository(Shop);
        const users = manager.getRepository(User);
        const shop = await shops.save(shops.create({ name: dto.shopName.trim() }));
        const user = await users.save(
          users.create({
            shopId: shop.id,
            email,
            passwordHash,
            role: 'ADMIN',
            active: true,
          }),
        );
        return { shop, user };
      });
    } catch (error) {
      if (
        error instanceof QueryFailedError &&
        (error.driverError as { code?: string }).code === '23505'
      ) {
        throw new ConflictException('Email already exists');
      }
      throw error;
    }

    return this.issueToken(created.user);
  }

  async login(dto: LoginDto) {
    if (Buffer.byteLength(dto.password, 'utf8') > 72) {
      throw new BadRequestException('Password must be at most 72 UTF-8 bytes');
    }
    const users = await this.users.find({ where: { email: dto.email.trim().toLowerCase() } });
    const matches: User[] = [];
    for (const user of users) {
      if (await bcrypt.compare(dto.password, user.passwordHash)) matches.push(user);
    }
    if (matches.length !== 1 || !matches[0].active) {
      throw new UnauthorizedException('Invalid credentials');
    }
    return this.issueToken(matches[0]);
  }

  private async issueToken(user: User) {
    return {
      accessToken: await this.jwtService.signAsync({ sub: user.id, shopId: user.shopId }),
      tokenType: 'Bearer',
      role: user.role,
      shopId: user.shopId,
    };
  }
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwtService: JwtService,
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest();
    const authorization = request.headers.authorization;
    if (typeof authorization !== 'string' || !authorization.startsWith('Bearer ')) {
      throw new UnauthorizedException();
    }

    try {
      const payload = await this.jwtService.verifyAsync(authorization.slice(7));
      const id = Number(payload.sub);
      const shopId = Number(payload.shopId);
      if (!Number.isSafeInteger(id) || id < 1 || !Number.isSafeInteger(shopId) || shopId < 1) {
        throw new UnauthorizedException();
      }
      const user = await this.users.findOne({ where: { id, shopId } });
      if (!user?.active) throw new UnauthorizedException();

      const authenticatedUser: AuthenticatedUser = {
        id: user.id,
        shopId: user.shopId,
        role: user.role,
      };
      request.user = authenticatedUser;

      const requiredRoles = this.reflector.getAllAndOverride<UserRole[]>(ROLES_KEY, [
        context.getHandler(),
        context.getClass(),
      ]);
      if (requiredRoles?.length && !requiredRoles.includes(user.role)) {
        throw new ForbiddenException();
      }
      return true;
    } catch (error) {
      if (error instanceof ForbiddenException) throw error;
      throw new UnauthorizedException();
    }
  }
}

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('register-shop')
  registerShop(@Body() dto: RegisterShopDto) {
    return this.authService.registerShop(dto);
  }

  @Public()
  @Post('login')
  login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }
}

@Module({
  imports: [
    TypeOrmModule.forFeature([Shop, User]),
    JwtModule.registerAsync({
      useFactory: () => {
        const secret = process.env.JWT_SECRET;
        if (!secret || secret.length < 32) {
          throw new Error('JWT_SECRET must be set to at least 32 characters');
        }
        return { secret, signOptions: { expiresIn: '1h' } };
      },
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtAuthGuard, { provide: APP_GUARD, useExisting: JwtAuthGuard }],
  exports: [AuthService, JwtAuthGuard],
})
export class AuthModule {}
