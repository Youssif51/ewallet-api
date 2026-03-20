import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../common/redis/redis.service';
import { UserStatus } from '@prisma/client';

@Injectable()
export class AdminService {
  constructor(private prisma: PrismaService, private redis: RedisService) {}

  async listUsers(page = 1, limit = 20, search?: string) {
    const where: any = {};
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
        { phone: { contains: search, mode: 'insensitive' } },
      ];
    }
    const skip = (page - 1) * limit;
    const [items, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true, name: true, email: true, phone: true,
          role: true, status: true, emailVerified: true, createdAt: true,
          wallet: { select: { id: true, balance: true, currency: true } },
        },
      }),
      this.prisma.user.count({ where }),
    ]);
    return { items, meta: { total, page, limit, totalPages: Math.ceil(total / limit) } }; // { items: User[], meta: { total: number, page: number, limit: number, totalPages: number } }
  }

  async getUserDetail(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        wallet: {
          include: {
            sentTransactions: { take: 10, orderBy: { createdAt: 'desc' } },
            receivedTransactions: { take: 10, orderBy: { createdAt: 'desc' } },
          },
        },
      },
    });
    if (!user) throw new NotFoundException('User not found');
    const { password, ...safeUser } = user as any;
    return safeUser;
  }

  async freezeUser(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');
    if (user.status === UserStatus.FROZEN) throw new BadRequestException('Account is already frozen');
    return this.prisma.user.update({ where: { id: userId }, data: { status: UserStatus.FROZEN } });
  }

  async unfreezeUser(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');
    if (user.status !== UserStatus.FROZEN) throw new BadRequestException('Account is not frozen');
    return this.prisma.user.update({ where: { id: userId }, data: { status: UserStatus.ACTIVE } });
  }

  async getPlatformStats() {
    const now = new Date();
    const todayStart = new Date(now.setHours(0, 0, 0, 0)); // new Date(2026-03-18T00:00:00.000Z)
    const weekStart = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000); // new Date(2026-03-11T00:00:00.000Z)
    const monthStart = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000); // new Date(2026-02-18T00:00:00.000Z)

    const [
      totalUsers, activeUsers, totalWallets, totalTransactions,
      dailyVolume, weeklyVolume, monthlyVolume,
      redisSize,
    ] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.user.count({ where: { status: UserStatus.ACTIVE } }),
      this.prisma.wallet.count(),
      this.prisma.transaction.count(),
      this.prisma.transaction.aggregate({ _sum: { amount: true }, where: { createdAt: { gte: todayStart }, status: 'COMPLETED' } }),
      this.prisma.transaction.aggregate({ _sum: { amount: true }, where: { createdAt: { gte: weekStart }, status: 'COMPLETED' } }),
      this.prisma.transaction.aggregate({ _sum: { amount: true }, where: { createdAt: { gte: monthStart }, status: 'COMPLETED' } }),
      this.redis.dbsize(),
    ]);

    return {
      users: { total: totalUsers, active: activeUsers },
      wallets: { total: totalWallets },
      transactions: { total: totalTransactions },
      volume: {
        daily: dailyVolume._sum.amount || 0,
        weekly: weeklyVolume._sum.amount || 0,
        monthly: monthlyVolume._sum.amount || 0,
      },
      system: { redisKeys: redisSize },
    };
  }
}
// log getPlatformStats() => { users: { total: 100, active: 80 }, wallets: { total: 100 }, transactions: { total: 100 }, volume: { daily: 100, weekly: 100, monthly: 100 }, system: { redisKeys: 100 } }3