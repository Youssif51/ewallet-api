import { Test, TestingModule } from '@nestjs/testing';
import { WalletService } from '../wallet.service';
import { PrismaService } from '../../../prisma/prisma.service';
import { RedisService } from '../../../common/redis/redis.service';
import { ConfigService } from '@nestjs/config';
import { NotificationsService } from '../../notifications/notifications.service';
import { UnprocessableEntityException } from '@nestjs/common';

describe('WalletService', () => {
  let service: WalletService;
  let prisma: any;
  let redis: jest.Mocked<RedisService>;

  const mockWallet = {
    id: 'wallet-123',
    userId: 'user-123',
    balance: '1000.0000',
    pendingHolds: '0.0000',
    currency: 'USD',
    version: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WalletService,
        {
          provide: PrismaService,
          useValue: {
            wallet: { findUnique: jest.fn().mockResolvedValue(mockWallet), update: jest.fn() },
            transaction: { create: jest.fn().mockResolvedValue({ id: 'txn-1', referenceId: 'ref-1' }) },
            user: { findUnique: jest.fn(), findFirst: jest.fn() },
            $transaction: jest.fn(fn => fn({ $queryRaw: jest.fn().mockResolvedValue([mockWallet]), wallet: { update: jest.fn() }, transaction: { create: jest.fn().mockResolvedValue({ id: 'txn-1', referenceId: 'ref-1' }) } })),
          },
        },
        {
          provide: RedisService,
          useValue: { get: jest.fn().mockResolvedValue(null), set: jest.fn(), del: jest.fn(), getJson: jest.fn().mockResolvedValue(null), setJson: jest.fn() },
        },
        {
          provide: ConfigService,
          useValue: { get: jest.fn().mockReturnValue(10000) },
        },
        {
          provide: NotificationsService,
          useValue: { createFinancialNotification: jest.fn() },
        },
      ],
    }).compile();

    service = module.get<WalletService>(WalletService);
    prisma = module.get(PrismaService);
    redis = module.get(RedisService);
  });

  describe('getBalance', () => {
    it('should return cached balance if available', async () => {
      redis.getJson = jest.fn().mockResolvedValue({ balance: '1000', currency: 'USD' });
      const result = await service.getBalance('user-123');
      expect(result.balance as any).toBe('1000');
    });

    it('should fetch from DB and cache if not cached', async () => {
      redis.getJson = jest.fn().mockResolvedValue(null);
      const result = await service.getBalance('user-123');
      expect(redis.setJson).toHaveBeenCalled();
    });
  });

  describe('deposit', () => {
    it('should deposit and return updated transaction', async () => {
      const result = await service.deposit('user-123', { amount: 100 });
      expect(result.transaction as any).toBeDefined();
    });
  });
});
