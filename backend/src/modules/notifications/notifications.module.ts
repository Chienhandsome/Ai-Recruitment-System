import { Module } from '@nestjs/common';
import { NotificationsService } from './notifications.service';

/**
 * Notifications moved to services/notification-service (own DB + RabbitMQ).
 * The HTTP endpoints /api/notifications/* are served there via the gateway.
 * This module only exposes the publishing facade used by core modules.
 */
@Module({
  providers: [NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
