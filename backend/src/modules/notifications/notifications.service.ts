import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NotificationType, Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { OutboxService } from '../../infrastructure/outbox/outbox.service';
import {
  NOTIFICATION_ROUTING_KEYS,
  type NotificationCreateRequestedV1,
  type NotificationPurgeByApplicationRequestedV1,
} from '../../infrastructure/outbox/notification-events';

export interface CreateNotificationInput {
  recipientUserId: string;
  applicationId?: string;
  type?: NotificationType;
  title: string;
  message: string;
  payload?: Prisma.InputJsonValue;
}

export interface UnreadSummary {
  unreadCount: number;
  applicationIdsWithUnread: Set<string>;
}

type OutboxClient = Pick<Prisma.TransactionClient, 'outboxEvent'>;

const UNREAD_SUMMARY_TIMEOUT_MS = 1_500;

/**
 * Facade kept with the old method names so callers did not change.
 * Notifications are no longer stored here: they belong to notification-service.
 * This class only enqueues commands in the outbox (same transaction as the
 * business change) and reads the unread count over the internal HTTP API.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly outbox: OutboxService,
    private readonly config: ConfigService,
  ) {}

  /** Atomic with the caller's transaction; idempotent on eventKey downstream. */
  async createNotificationOnce(
    client: OutboxClient,
    eventKey: string,
    input: CreateNotificationInput,
  ) {
    await this.outbox.enqueue(
      NOTIFICATION_ROUTING_KEYS.CREATE_REQUESTED,
      this.toEvent(eventKey, input) as unknown as Prisma.InputJsonValue,
      client,
    );
  }

  /** Best effort (same contract as before): never throws, returns null on failure. */
  async createNotification(input: CreateNotificationInput) {
    const eventKey = `adhoc:${randomUUID()}`;
    try {
      await this.outbox.enqueue(
        NOTIFICATION_ROUTING_KEYS.CREATE_REQUESTED,
        this.toEvent(eventKey, input) as unknown as Prisma.InputJsonValue,
      );
      return { eventKey };
    } catch (error) {
      this.logger.error(
        `Failed to enqueue notification for user ${input.recipientUserId}: ${String(error)}`,
      );
      return null;
    }
  }

  /** Ask notification-service to delete notifications of removed applications. */
  async purgeByApplicationIds(client: OutboxClient, applicationIds: string[]) {
    if (applicationIds.length === 0) return;
    const event: NotificationPurgeByApplicationRequestedV1 = {
      applicationIds,
      occurredAt: new Date().toISOString(),
    };
    await this.outbox.enqueue(
      NOTIFICATION_ROUTING_KEYS.PURGE_BY_APPLICATION_REQUESTED,
      event as unknown as Prisma.InputJsonValue,
      client,
    );
  }

  /**
   * Synchronous read from notification-service. Degrades to "nothing unread"
   * when the service is down, so core pages still render.
   */
  async getUnreadSummary(userId: string): Promise<UnreadSummary> {
    const empty: UnreadSummary = {
      unreadCount: 0,
      applicationIdsWithUnread: new Set(),
    };
    const baseUrl = this.config.get<string>('NOTIFICATION_SERVICE_URL');
    const token = this.config.get<string>('INTERNAL_SERVICE_TOKEN');
    if (!baseUrl || !token) return empty;

    try {
      const url = new URL(
        '/api/internal/notifications/unread-summary',
        baseUrl,
      );
      url.searchParams.set('userId', userId);
      const response = await fetch(url, {
        headers: { 'x-internal-token': token },
        signal: AbortSignal.timeout(UNREAD_SUMMARY_TIMEOUT_MS),
      });
      if (!response.ok) return empty;
      const body = (await response.json()) as {
        unreadCount?: unknown;
        applicationIdsWithUnread?: unknown;
      };
      return {
        unreadCount:
          typeof body.unreadCount === 'number' ? body.unreadCount : 0,
        applicationIdsWithUnread: new Set(
          Array.isArray(body.applicationIdsWithUnread)
            ? body.applicationIdsWithUnread.filter(
                (id): id is string => typeof id === 'string',
              )
            : [],
        ),
      };
    } catch (error) {
      this.logger.warn(
        `notification-service unread-summary unavailable: ${String(error)}`,
      );
      return empty;
    }
  }

  private toEvent(
    eventKey: string,
    input: CreateNotificationInput,
  ): NotificationCreateRequestedV1 {
    return {
      eventKey,
      recipientUserId: input.recipientUserId,
      applicationId: input.applicationId ?? null,
      type: input.type ?? NotificationType.APPLICATION_STATUS_CHANGED,
      title: input.title,
      message: input.message,
      payload: input.payload ?? null,
      occurredAt: new Date().toISOString(),
    };
  }
}
