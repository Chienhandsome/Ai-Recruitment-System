/**
 * Event contracts between core-service (publisher) and notification-service (consumer).
 * KEEP IN SYNC with services/notification-service/src/contracts/notification-events.ts.
 * Breaking changes require a new routing key version (.v2), never an edit of .v1.
 */
export const EVENTS_EXCHANGE = 'ai_recruitment_events';
export const DEAD_LETTER_EXCHANGE = 'ai_recruitment_dlx';

export const NOTIFICATION_ROUTING_KEYS = {
  CREATE_REQUESTED: 'notifications.create.requested.v1',
  PURGE_BY_APPLICATION_REQUESTED:
    'notifications.purge-by-application.requested.v1',
} as const;

export const NOTIFICATION_SERVICE_QUEUE = 'notification_service.commands';
export const NOTIFICATION_SERVICE_DEAD_QUEUE =
  'notification_service.commands.dead';
export const NOTIFICATION_SERVICE_DEAD_ROUTING_KEY =
  'notifications.commands.dead';

export type NotificationTypeValue =
  | 'APPLICATION_STATUS_CHANGED'
  | 'INTERVIEW_SCHEDULED'
  | 'MATCHING_COMPLETED'
  | 'SYSTEM_ALERT';

export interface NotificationCreateRequestedV1 {
  /** Idempotency key: the same eventKey never produces two notifications. */
  eventKey: string;
  recipientUserId: string;
  applicationId?: string | null;
  type?: NotificationTypeValue;
  title: string;
  message: string;
  payload?: unknown;
  occurredAt: string;
}

export interface NotificationPurgeByApplicationRequestedV1 {
  applicationIds: string[];
  occurredAt: string;
}
