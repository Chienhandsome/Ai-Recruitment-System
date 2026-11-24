import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
  Sse,
  UseGuards,
} from '@nestjs/common';
import { NotificationStatus } from '@prisma/client';
import type { Observable } from 'rxjs';
import { CurrentUser } from '../auth/current-user.decorator';
import { SupabaseJwtGuard } from '../auth/supabase-jwt.guard';
import type { AuthenticatedUser } from '../auth/auth.types';
import { NotificationsService } from './notifications.service';
import { NotificationStreamService, type SseMessage } from './notification-stream.service';

const STATUSES = new Set<string>(Object.values(NotificationStatus));

/** Same public API as the old monolith endpoints, so the frontend paths do not change. */
@UseGuards(SupabaseJwtGuard)
@Controller('notifications')
export class NotificationsController {
  constructor(
    private readonly notifications: NotificationsService,
    private readonly stream: NotificationStreamService,
  ) {}

  @Get()
  findMyNotifications(
    @CurrentUser() user: AuthenticatedUser,
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.notifications.findMyNotifications(user.id, {
      status: status && STATUSES.has(status) ? (status as NotificationStatus) : undefined,
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 20,
    });
  }

  @Get('unread-count')
  getUnreadCount(@CurrentUser() user: AuthenticatedUser) {
    return this.notifications.getUnreadCount(user.id);
  }

  /** Server-Sent Events: pushes a signal whenever this user's notifications change. */
  @Sse('stream')
  subscribe(@CurrentUser() user: AuthenticatedUser): Observable<SseMessage> {
    return this.stream.streamFor(user.id);
  }

  @Patch('read-all')
  @HttpCode(HttpStatus.OK)
  markAllAsRead(@CurrentUser() user: AuthenticatedUser) {
    return this.notifications.markAllAsRead(user.id);
  }

  @Patch('application/:applicationId/read')
  @HttpCode(HttpStatus.OK)
  markByApplicationId(
    @CurrentUser() user: AuthenticatedUser,
    @Param('applicationId', ParseUUIDPipe) applicationId: string,
  ) {
    return this.notifications.markByApplicationId(user.id, applicationId);
  }

  @Patch(':id/read')
  @HttpCode(HttpStatus.OK)
  markAsRead(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.notifications.markAsRead(user.id, id);
  }
}
