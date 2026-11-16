import { Module } from '@nestjs/common';
import { RabbitMQModule } from '../../infrastructure/rabbitmq/rabbitmq.module';
import { OfferAcceptedOutboxService } from './offer-accepted-outbox.service';
import { OffersController } from './offers.controller';
import { OffersService } from './offers.service';
import { AuthModule } from '../auth/auth.module';
import { ApplicationsModule } from '../applications/applications.module';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [AuthModule, RabbitMQModule, ApplicationsModule, NotificationsModule],
  controllers: [OffersController],
  providers: [OffersService, OfferAcceptedOutboxService],
  exports: [OffersService],
})
export class OffersModule {}
