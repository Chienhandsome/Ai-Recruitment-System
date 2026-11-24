import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { NotificationStatus, NotificationType, Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import type {
  NotificationCreateRequestedV1,
  NotificationPurgeByApplicationRequestedV1,
} from '../contracts/notification-events';
import { NotificationStreamService } from './notification-stream.service';

const NOTIFICATION_TYPES = new Set<string>(Object.values(NotificationType));

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly stream: NotificationStreamService,
  ) {}

  /** Idempotent: a redelivered event with the same eventKey is ignored. */
  async handleCreateRequested(event: NotificationCreateRequestedV1) {
    if (!event?.eventKey || !event.recipientUserId || !event.title || !event.message) {
      throw new Error('Invalid notifications.create.requested.v1 payload');
    }
    const type =
      event.type && NOTIFICATION_TYPES.has(event.type)
        ? (event.type as NotificationType)
        : NotificationType.APPLICATION_STATUS_CHANGED;

    const result = await this.prisma.notification.createMany({
      data: {
        eventKey: event.eventKey,
        recipientUserId: event.recipientUserId,
        applicationId: event.applicationId ?? null,
        type,
        status: NotificationStatus.UNREAD,
        title: event.title,
        message: event.message,
        payload:
          event.payload === undefined || event.payload === null
            ? Prisma.DbNull
            : (event.payload as Prisma.InputJsonValue),
      },
      skipDuplicates: true,
    });

    if (result.count > 0) {
      this.stream.emit({ userId: event.recipientUserId, kind: 'created' });
    } else {
      this.logger.debug(`Duplicate notification event ignored: ${event.eventKey}`);
    }
  }

  async handlePurgeByApplicationRequested(
    event: NotificationPurgeByApplicationRequestedV1,
  ) {
    const ids = Array.isArray(event?.applicationIds)
      ? event.applicationIds.filter((id) => typeof id === 'string' && id.length > 0)
      : [];
    if (ids.length === 0) return;
    const { count } = await this.prisma.notification.deleteMany({
      where: { applicationId: { in: ids } },
    });
    this.logger.log(`Purged ${count} notification(s) for ${ids.length} application(s)`);
  }

  async findMyNotifications(
    userId: string,
    params: { status?: NotificationStatus; page: number; limit: number },
  ) {
    const page = Math.max(1, params.page || 1);
    const limit = Math.min(100, Math.max(1, params.limit || 20));
    const where: Prisma.NotificationWhereInput = {
      recipientUserId: userId,
      ...(params.status ? { status: params.status } : {}),
    };

    const [total, unreadCount, items] = await Promise.all([
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({
        where: { recipientUserId: userId, status: NotificationStatus.UNREAD },
      }),
      this.prisma.notification.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    return {
      data: items,
      meta: { total, unreadCount, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async getUnreadCount(userId: string) {
    const unreadCount = await this.prisma.notification.count({
      where: { recipientUserId: userId, status: NotificationStatus.UNREAD },
    });
    return { unreadCount };
  }

  /** Total unread + which applications have unread updates (for "new update" badges). */
  async getUnreadSummary(userId: string) {
    const [unreadCount, groups] = await Promise.all([
      this.prisma.notification.count({
        where: { recipientUserId: userId, status: NotificationStatus.UNREAD },
      }),
      this.prisma.notification.groupBy({
        by: ['applicationId'],
        where: {
          recipientUserId: userId,
          status: NotificationStatus.UNREAD,
          applicationId: { not: null },
        },
      }),
    ]);
    return {
      unreadCount,
      applicationIdsWithUnread: groups
        .map((group) => group.applicationId)
        .filter((id): id is string => typeof id === 'string'),
    };
  }

  async markAsRead(userId: string, notificationId: string) {
    const existing = await this.prisma.notification.findFirst({
      where: { id: notificationId, recipientUserId: userId },
    });
    if (!existing) {
      throw new NotFoundException('Không tìm thấy thông báo.');
    }
    const updated = await this.prisma.notification.update({
      where: { id: notificationId },
      data: { status: NotificationStatus.READ, readAt: new Date() },
    });
    this.stream.emit({ userId, kind: 'updated', notificationId });
    return updated;
  }

  async markAllAsRead(userId: string) {
    const result = await this.prisma.notification.updateMany({
      where: { recipientUserId: userId, status: NotificationStatus.UNREAD },
      data: { status: NotificationStatus.READ, readAt: new Date() },
    });
    this.stream.emit({ userId, kind: 'updated' });
    return { updatedCount: result.count };
  }

  async markByApplicationId(userId: string, applicationId: string) {
    const result = await this.prisma.notification.updateMany({
      where: { recipientUserId: userId, applicationId, status: NotificationStatus.UNREAD },
      data: { status: NotificationStatus.READ, readAt: new Date() },
    });
    this.stream.emit({ userId, kind: 'updated' });
    return { updatedCount: result.count };
  }
}
