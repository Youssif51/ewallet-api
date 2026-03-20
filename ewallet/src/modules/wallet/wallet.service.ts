import {
  Injectable, NotFoundException, UnprocessableEntityException,
  BadRequestException, Logger,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../common/redis/redis.service';
import { ConfigService } from '@nestjs/config';
import { NotificationsService } from '../notifications/notifications.service';
import { DepositDto } from './dto/deposit.dto';
import { WithdrawDto } from './dto/withdraw.dto';
import { TransferDto } from './dto/transfer.dto';
import { TransactionType, TransactionStatus } from '@prisma/client';
import { Decimal } from '@prisma/client/runtime/library';
import { v4 as uuidv4 } from 'uuid';

const BALANCE_CACHE_TTL = 30;
const BALANCE_CACHE_PREFIX = 'wallet_balance:';
const DAILY_TRANSFER_PREFIX = 'daily_transfer:';

type BalanceResponse = {
  balance: any;
  pendingHolds?: any;
  currency: string;
  lastUpdated?: any;
};

type DepositResponse = {
  transaction: any;
  balance: any;
};

@Injectable()
export class WalletService {
  private readonly logger = new Logger(WalletService.name);

  constructor(
    private prisma: PrismaService,
    private redis: RedisService,
    private config: ConfigService,
    private notifications: NotificationsService,
  ) {}

  async getBalance(userId: string): Promise<BalanceResponse> {
    const cacheKey = `${BALANCE_CACHE_PREFIX}${userId}`;
    const cached = await this.redis.getJson<BalanceResponse>(cacheKey);
    if (cached) return cached;

    const wallet = await this.prisma.wallet.findUnique({ where: { userId } });
    if (!wallet) throw new NotFoundException('Wallet not found');

    const result = {
      balance: wallet.balance,
      pendingHolds: wallet.pendingHolds,
      currency: wallet.currency,
      lastUpdated: wallet.updatedAt,
    };
    await this.redis.setJson(cacheKey, result, BALANCE_CACHE_TTL);
    return result;
  }

  async deposit(userId: string, dto: DepositDto, idempotencyKey?: string): Promise<DepositResponse> {
    if (idempotencyKey) {
      const cached = await this.redis.get(`idempotency:${idempotencyKey}`);
      if (cached) return JSON.parse(cached) as DepositResponse;
    }

    const amount = new Decimal(dto.amount);

    const result = await this.prisma.$transaction(async (tx) => {
      const wallet = await tx.$queryRaw<any[]>`
        SELECT * FROM "wallets" WHERE "userId" = ${userId} FOR UPDATE
      `; // console.log(wallet) => { id: '123', userId: '123', balance: '100', pendingHolds: '0', currency: 'USD', version: 0, createdAt: '2021-01-01', updatedAt: '2021-01-01' }
      if (!wallet[0]) throw new NotFoundException('Wallet not found');

      const newBalance = new Decimal(wallet[0].balance).plus(amount);

      await tx.wallet.update({
        where: { userId },
        data: { balance: newBalance, version: { increment: 1 } },
      });

      const transaction = await tx.transaction.create({
        data: {
          type: TransactionType.DEPOSIT,
          status: TransactionStatus.COMPLETED,
          amount,
          currency: dto.currency || wallet[0].currency,
          walletBalanceAfter: newBalance,
          recipientWalletId: wallet[0].id,
          note: dto.note,
          idempotencyKey,
          referenceId: uuidv4(),
        },
      });

      return { transaction, newBalance };
    });

    await this.invalidateBalanceCache(userId);
    await this.notifications.createFinancialNotification(userId, 'Deposit Successful', 
      `$${amount} has been deposited to your wallet`, 'DEPOSIT', { amount, referenceId: result.transaction.referenceId });

    const response = { transaction: result.transaction, balance: result.newBalance };
    if (idempotencyKey) await this.redis.set(`idempotency:${idempotencyKey}`, JSON.stringify(response), 86400);
    return response;
  }

  async withdraw(userId: string, dto: WithdrawDto, idempotencyKey?: string) {
    if (idempotencyKey) {
      const cached = await this.redis.get(`idempotency:${idempotencyKey}`);
      if (cached) return JSON.parse(cached);
    }

    const amount = new Decimal(dto.amount);

    const result = await this.prisma.$transaction(async (tx) => {
      const wallet = await tx.$queryRaw<any[]>`
        SELECT * FROM "wallets" WHERE "userId" = ${userId} FOR UPDATE
      `;
      if (!wallet[0]) throw new NotFoundException('Wallet not found');

      const available = new Decimal(wallet[0].balance).minus(new Decimal(wallet[0].pendingHolds));
      if (available.lessThan(amount)) {
        throw new UnprocessableEntityException(
          `Insufficient balance. Available: ${available.toFixed(2)}, Requested: ${amount.toFixed(2)}`
        );
      }

      const newBalance = new Decimal(wallet[0].balance).minus(amount);

      await tx.wallet.update({
        where: { userId },
        data: { balance: newBalance, version: { increment: 1 } },
      });

      const transaction = await tx.transaction.create({
        data: {
          type: TransactionType.WITHDRAWAL,
          status: TransactionStatus.COMPLETED,
          amount,
          currency: dto.currency || wallet[0].currency,
          walletBalanceAfter: newBalance,
          senderWalletId: wallet[0].id,
          note: dto.note,
          idempotencyKey,
          referenceId: uuidv4(),
          metadata: { destination: dto.destination },
        },
      });

      return { transaction, newBalance };
    });

    await this.invalidateBalanceCache(userId);
    await this.notifications.createFinancialNotification(userId, 'Withdrawal Successful',
      `$${amount} has been withdrawn from your wallet`, 'WITHDRAWAL', { amount, referenceId: result.transaction.referenceId });

    const response = { transaction: result.transaction, balance: result.newBalance };
    if (idempotencyKey) await this.redis.set(`idempotency:${idempotencyKey}`, JSON.stringify(response), 86400);
    return response;
  }

  async transfer(userId: string, dto: TransferDto, idempotencyKey?: string) {
    if (idempotencyKey) {
      const cached = await this.redis.get(`idempotency:${idempotencyKey}`);
      if (cached) return JSON.parse(cached);
    }

    const maxDailyTransfer = this.config.get<number>('MAX_DAILY_TRANSFER', 10000);
    const dailyKey = `${DAILY_TRANSFER_PREFIX}${userId}:${new Date().toISOString().slice(0, 10)}`;
    const dailyTotal = parseFloat((await this.redis.get(dailyKey)) || '0');
    if (dailyTotal + dto.amount > maxDailyTransfer) {
      throw new BadRequestException(`Daily transfer limit of $${maxDailyTransfer} exceeded`);
    }

    const amount = new Decimal(dto.amount); // console.log(amount) => 100.00 

    // Find recipient
    const recipientUser = await this.prisma.user.findFirst({
      where: { OR: [{ email: dto.recipient }, { wallet: { id: dto.recipient } }] },
      include: { wallet: true },
    });
    if (!recipientUser?.wallet) throw new NotFoundException('Recipient not found');
    if (recipientUser.id === userId) throw new BadRequestException('Cannot transfer to yourself');

    const senderUser = await this.prisma.user.findUnique({ where: { id: userId }, include: { wallet: true } });
    if (!senderUser?.wallet) throw new NotFoundException('Sender wallet not found');

    // Lock in consistent order (lower ID first) to prevent deadlocks
    const [firstId, secondId] = [senderUser.wallet.id, recipientUser.wallet.id].sort(); // console.log(firstId, secondId) => '123', '456'

    const result = await this.prisma.$transaction(async (tx) => {
      const wallets = await tx.$queryRaw<any[]>`
        SELECT * FROM "wallets" WHERE "id" IN (${firstId}, ${secondId}) ORDER BY "id" FOR UPDATE
      `;
      const senderWallet = wallets.find(w => w.id === senderUser.wallet!.id);
      const recipientWallet = wallets.find(w => w.id === recipientUser.wallet!.id);

      const available = new Decimal(senderWallet.balance).minus(new Decimal(senderWallet.pendingHolds));
      if (available.lessThan(amount)) {
        throw new UnprocessableEntityException(`Insufficient balance`);
      }

      const senderNewBalance = new Decimal(senderWallet.balance).minus(amount);
      const recipientNewBalance = new Decimal(recipientWallet.balance).plus(amount);
      const currency = dto.currency || senderWallet.currency;
      const refId = uuidv4();

      await tx.wallet.update({ where: { id: senderWallet.id }, data: { balance: senderNewBalance, version: { increment: 1 } } });
      await tx.wallet.update({ where: { id: recipientWallet.id }, data: { balance: recipientNewBalance, version: { increment: 1 } } });

      const [debitTxn, creditTxn] = await Promise.all([
        tx.transaction.create({
          data: {
            type: TransactionType.TRANSFER_SEND,
            status: TransactionStatus.COMPLETED,
            amount, currency,
            walletBalanceAfter: senderNewBalance,
            senderWalletId: senderWallet.id,
            recipientWalletId: recipientWallet.id,
            note: dto.note,
            referenceId: refId,
            idempotencyKey,
            metadata: { recipientEmail: recipientUser.email },
          },
        }),
        tx.transaction.create({
          data: {
            type: TransactionType.TRANSFER_RECEIVE,
            status: TransactionStatus.COMPLETED,
            amount, currency,
            walletBalanceAfter: recipientNewBalance,
            senderWalletId: senderWallet.id,
            recipientWalletId: recipientWallet.id,
            note: dto.note,
            referenceId: uuidv4(),
            metadata: { senderEmail: senderUser.email },
          },
        }),
      ]);

      return { debitTxn, creditTxn, senderNewBalance, recipientNewBalance };
    });

    await Promise.all([
      this.invalidateBalanceCache(userId),
      this.invalidateBalanceCache(recipientUser.id),
    ]);

    // Update daily limit
    const newDaily = dailyTotal + dto.amount;
    await this.redis.set(dailyKey, String(newDaily), 86400); // 

    // Notify both parties
    await Promise.all([
      this.notifications.createFinancialNotification(userId, 'Transfer Sent',
        `You sent $${amount} to ${recipientUser.name}`, 'TRANSFER_SEND', { amount }),
      this.notifications.createFinancialNotification(recipientUser.id, 'Transfer Received',
        `You received $${amount} from ${senderUser.name}`, 'TRANSFER_RECEIVE', { amount }),
    ]);

    const response = { debitTransaction: result.debitTxn, balance: result.senderNewBalance };
    if (idempotencyKey) await this.redis.set(`idempotency:${idempotencyKey}`, JSON.stringify(response), 86400);
    return response;
  }

  private async invalidateBalanceCache(userId: string) {
    await this.redis.del(`${BALANCE_CACHE_PREFIX}${userId}`);
  }
}
