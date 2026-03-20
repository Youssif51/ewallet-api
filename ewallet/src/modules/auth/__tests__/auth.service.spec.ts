import { Test, TestingModule } from '@nestjs/testing';
import { AuthService } from '../auth.service';
import { PrismaService } from '../../../prisma/prisma.service';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { RedisService } from '../../../common/redis/redis.service';
import { ConflictException, UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';

describe('AuthService', () => {
  let service: AuthService;
  let prisma: jest.Mocked<PrismaService>;
  let redis: jest.Mocked<RedisService>;
  let jwtService: jest.Mocked<JwtService>;

  const mockUser = {
    id: 'user-123',
    name: 'Test User',
    email: 'test@example.com',
    phone: '+201000000000',
    password: '$2b$12$hashedpassword',
    role: 'USER' as any,
    status: 'ACTIVE' as any,
    emailVerified: false,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        {
          provide: PrismaService,
          useValue: {
            user: { findUnique: jest.fn(), create: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
            wallet: { create: jest.fn() },
            refreshToken: { create: jest.fn(), findUnique: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
            $transaction: jest.fn(fn => fn({ user: { create: jest.fn().mockResolvedValue(mockUser) }, wallet: { create: jest.fn() } })),
          },
        },
        {
          provide: JwtService,
          useValue: { sign: jest.fn().mockReturnValue('token'), verify: jest.fn() },
        },
        {
          provide: ConfigService,
          useValue: { get: jest.fn((key: string, def: any) => def || key) },
        },
        {
          provide: RedisService,
          useValue: { get: jest.fn(), set: jest.fn(), del: jest.fn(), exists: jest.fn().mockResolvedValue(false), incr: jest.fn().mockResolvedValue(1), expire: jest.fn() },
        },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
    prisma = module.get(PrismaService);
    redis = module.get(RedisService);
    jwtService = module.get(JwtService);
  });

  describe('register', () => {
    it('should register a new user and create wallet', async () => {
      prisma.user.findUnique = jest.fn().mockResolvedValue(null);
      prisma.refreshToken.create = jest.fn().mockResolvedValue({});

      const result = await service.register({
        name: 'Test User',
        email: 'test@example.com',
        phone: '+201000000000',
        password: 'SecurePass@123',
      });

      expect(result.user.email).toBe(mockUser.email);
      expect(result.accessToken).toBeDefined();
    });

    it('should throw ConflictException for duplicate email', async () => {
      prisma.user.findUnique = jest.fn().mockResolvedValue(mockUser);
      await expect(service.register({
        name: 'Test',
        email: 'test@example.com',
        phone: '+201000000000',
        password: 'SecurePass@123',
      })).rejects.toThrow(ConflictException);
    });
  });

  describe('login', () => {
    it('should return tokens on valid credentials', async () => {
      prisma.user.findUnique = jest.fn().mockResolvedValue(mockUser);
      prisma.refreshToken.create = jest.fn().mockResolvedValue({});
      jest.spyOn(bcrypt, 'compare').mockResolvedValue(true as never);

      const result = await service.login({ email: 'test@example.com', password: 'SecurePass@123' });
      expect(result.accessToken).toBeDefined();
    });

    it('should throw UnauthorizedException for wrong password', async () => {
      prisma.user.findUnique = jest.fn().mockResolvedValue(mockUser);
      jest.spyOn(bcrypt, 'compare').mockResolvedValue(false as never);

      await expect(service.login({ email: 'test@example.com', password: 'wrong' }))
        .rejects.toThrow(UnauthorizedException);
    });
  });
});
