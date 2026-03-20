import { Injectable, NotFoundException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { ListTransactionsDto } from './dto/list-transactions.dto';

@Injectable()
export class TransactionsService {
  constructor(private prisma: PrismaService) {}

  async listTransactions(userId: string, dto: ListTransactionsDto) {
    const wallet = await this.prisma.wallet.findUnique({ where: { userId } });
    if (!wallet) throw new NotFoundException('Wallet not found');

    const where: any = {
      OR: [{ senderWalletId: wallet.id }, { recipientWalletId: wallet.id }],
    }; // console.log(where) => { OR: [ { senderWalletId: '67d60000-0000-0000-0000-000000000000' }, { recipientWalletId: '67d60000-0000-0000-0000-000000000000' } ] }

    if (dto.type) where.type = dto.type; // console.log(where) => { OR: [ { senderWalletId: '67d60000-0000-0000-0000-000000000000' }, { recipientWalletId: '67d60000-0000-0000-0000-000000000000' } ], type: 'DEPOSIT' }
    if (dto.status) where.status = dto.status; // console.log(where) => { OR: [ { senderWalletId: '67d60000-0000-0000-0000-000000000000' }, { recipientWalletId: '67d60000-0000-0000-0000-000000000000' } ], type: 'DEPOSIT', status: 'COMPLETED' }
    if (dto.dateFrom || dto.dateTo) {
      where.createdAt = {};
      if (dto.dateFrom) where.createdAt.gte = new Date(dto.dateFrom);
      if (dto.dateTo) where.createdAt.lte = new Date(dto.dateTo); // console.log(where) => { OR: [ { senderWalletId: '67d60000-0000-0000-0000-000000000000' }, { recipientWalletId: '67d60000-0000-0000-0000-000000000000' } ], type: 'DEPOSIT', status: 'COMPLETED', createdAt: { gte: 2025-01-01T00:00:00.000Z, lte: 2025-12-31T23:59:59.999Z } }
    }
    if (dto.minAmount !== undefined || dto.maxAmount !== undefined) {
      where.amount = {};
      if (dto.minAmount !== undefined) where.amount.gte = dto.minAmount;
      if (dto.maxAmount !== undefined) where.amount.lte = dto.maxAmount;
    }

    const validSortFields = ['createdAt', 'amount'];
    const sortBy = validSortFields.includes(dto.sortBy!) ? dto.sortBy! : 'createdAt';

    const page = dto.page || 1;
    const limit = dto.limit || 20;
    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      this.prisma.transaction.findMany({
        where,
        orderBy: { [sortBy]: dto.sortOrder || 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.transaction.count({ where }),
    ]);

    return {
      items,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getTransaction(userId: string, transactionId: string) {
    const wallet = await this.prisma.wallet.findUnique({ where: { userId } });
    if (!wallet) throw new NotFoundException('Wallet not found');

    const transaction = await this.prisma.transaction.findUnique({ where: { id: transactionId } });
    if (!transaction) throw new NotFoundException('Transaction not found');

    if (transaction.senderWalletId !== wallet.id && transaction.recipientWalletId !== wallet.id) {
      throw new ForbiddenException('Access denied to this transaction');
    }

    return transaction;
  }
}
