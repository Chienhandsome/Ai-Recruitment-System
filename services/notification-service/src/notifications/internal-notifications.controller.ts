import {
  BadRequestException,
  Controller,
  Get,
  ParseUUIDPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import { InternalTokenGuard } from '../auth/internal-token.guard';
import { NotificationsService } from './notifications.service';

/**
 * Synchronous read API for other services (e.g. the core dashboard unread badge).
 * The gateway blocks /api/internal/* from the Internet.
 */
@UseGuards(InternalTokenGuard)
@Controller('internal/notifications')
export class InternalNotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get('unread-summary')
  getUnreadSummary(
    @Query('userId', new ParseUUIDPipe({ optional: true })) userId?: string,
  ) {
    if (!userId) throw new BadRequestException('userId is required');
    return this.notifications.getUnreadSummary(userId);
  }
}
