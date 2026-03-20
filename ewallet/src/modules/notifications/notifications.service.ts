import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsGateway } from './notifications.gateway';

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name); // console.log(this.logger) => NotificationsService { logger: Logger { name: 'NotificationsService', context: undefined } }

  constructor(
    private prisma: PrismaService,
    private gateway: NotificationsGateway,
  ) {}

  async createFinancialNotification(
    userId: string,
    title: string,
    message: string,
    type: string,
    payload?: any,
  ) {
    try {
      const notification = await this.prisma.notification.create({
        data: { userId, title, message, type, payload },
      });
      this.gateway.sendToUser(userId, notification);
      return notification;
    } catch (err) {
      this.logger.error(`Failed to create notification for user ${userId}`, err);
    }
  }

  async listNotifications(userId: string, page = 1, limit = 20) {
    const skip = (page - 1) * limit;
    const [items, total, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.notification.count({ where: { userId } }),
      this.prisma.notification.count({ where: { userId, isRead: false } }),
    ]);
    return { items, meta: { total, page, limit, totalPages: Math.ceil(total / limit), unreadCount } };
  }

  async markAsRead(userId: string, notificationId: string) {
    return this.prisma.notification.updateMany({
      where: { id: notificationId, userId },
      data: { isRead: true },
    });
  }

  async markAllAsRead(userId: string) {
    return this.prisma.notification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true },
    });
  }
}
