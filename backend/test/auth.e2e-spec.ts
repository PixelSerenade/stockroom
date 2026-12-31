import { Controller, Get, INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { getDataSourceToken, getRepositoryToken, TypeOrmModule } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import request from 'supertest';
import { AuthModule, Roles } from '../src/auth.js';
import { User } from '../src/entities.js';

@Controller('probe')
class ProbeController {
  @Get('admin')
  @Roles('ADMIN')
  adminOnly() {
    return { ok: true };
  }
}

describe('Authentication (e2e)', () => {
  let app: INestApplication;
  let userRepository: { find: jest.Mock; findOne: jest.Mock };
  let transaction: jest.Mock;

  beforeAll(async () => {
    process.env.JWT_SECRET = 'e2e-test-secret-with-at-least-32-characters';
    const shopRepository = {
      create: jest.fn((data) => data),
      save: jest.fn(async (data) => ({ id: 7, ...data })),
    };
    const txUserRepository = {
      create: jest.fn((data) => data),
      save: jest.fn(async (data) => ({ id: 8, ...data })),
    };
    transaction = jest.fn(async (callback) =>
      callback({
        getRepository: (entity) => (entity === User ? txUserRepository : shopRepository),
      }),
    );
    userRepository = { find: jest.fn(), findOne: jest.fn() };

    const moduleRef = await Test.createTestingModule({
      imports: [
        TypeOrmModule.forRoot({
          type: 'postgres',
          host: '127.0.0.1',
          username: 'test',
          password: 'test',
          database: 'test',
        }),
        AuthModule,
      ],
      controllers: [ProbeController],
    })
      .overrideProvider(getRepositoryToken(User))
      .useValue(userRepository)
      .overrideProvider(getDataSourceToken())
      .useValue({
        options: { type: 'postgres' },
        entityMetadatas: [],
        transaction,
        getRepository: () => userRepository,
      })
      .compile();

    app = moduleRef.createNestApplication();
    const { ValidationPipe } = await import('@nestjs/common');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('registers a shop and admin transactionally and returns a token', async () => {
    const response = await request(app.getHttpServer())
      .post('/auth/register-shop')
      .send({ shopName: 'New Shop', email: 'admin@example.com', password: 'password-strong-123' })
      .expect(201);

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(response.body).toMatchObject({ role: 'ADMIN', shopId: 7, tokenType: 'Bearer' });
    expect(response.body.accessToken).toEqual(expect.any(String));
  });

  it('validates request shape and password requirements strictly', async () => {
    await request(app.getHttpServer())
      .post('/auth/register-shop')
      .send({ shopName: 'Shop', email: 'admin@example.com', password: 'short', shopId: 5 })
      .expect(400);
  });

  it('logs in with a password hash and returns the current role', async () => {
    const passwordHash = await bcrypt.hash('password-strong-123', 4);
    userRepository.find.mockResolvedValue([
      { id: 8, shopId: 7, email: 'admin@example.com', passwordHash, role: 'ADMIN', active: true },
    ]);

    const response = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'ADMIN@example.com', password: 'password-strong-123' })
      .expect(201);

    expect(response.body.role).toBe('ADMIN');
    expect(response.body.accessToken).toEqual(expect.any(String));
  });

  it('reloads the user, blocks inactive accounts, and applies role metadata', async () => {
    const jwt = app.get(JwtService);
    const token = await jwt.signAsync({ sub: 8, shopId: 7 });

    userRepository.findOne.mockResolvedValue({
      id: 8,
      shopId: 7,
      role: 'ADMIN',
      active: false,
    });
    await request(app.getHttpServer())
      .get('/probe/admin')
      .set('Authorization', `Bearer ${token}`)
      .expect(401);

    userRepository.findOne.mockResolvedValue({ id: 8, shopId: 7, role: 'CASHIER', active: true });
    await request(app.getHttpServer())
      .get('/probe/admin')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);

    userRepository.findOne.mockResolvedValue({ id: 8, shopId: 7, role: 'ADMIN', active: true });
    await request(app.getHttpServer())
      .get('/probe/admin')
      .set('Authorization', `Bearer ${token}`)
      .expect(200)
      .expect({ ok: true });
  });
});
