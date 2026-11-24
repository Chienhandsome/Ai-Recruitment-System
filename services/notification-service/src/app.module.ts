import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { InternalTokenGuard } from './auth/internal-token.guard';
import { SupabaseJwtGuard } from './auth/supabase-jwt.guard';
import { PrismaService } from './database/prisma.service';
import { HealthController } from './health/health.controller';
import { NotificationCommandsConsumer } from './messaging/notification-commands.consumer';
import { InternalNotificationsController } from './notifications/internal-notifications.controller';
import { NotificationStreamService } from './notifications/notification-stream.service';
import { NotificationsController } from './notifications/notifications.controller';
import { NotificationsService } from './notifications/notifications.service';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true })],
  controllers: [NotificationsController, InternalNotificationsController, HealthController],
  providers: [
    PrismaService,
    SupabaseJwtGuard,
    InternalTokenGuard,
    NotificationStreamService,
    NotificationsService,
    NotificationCommandsConsumer,
  ],
})
export class AppModule {}
