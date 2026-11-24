import { Module } from '@nestjs/common';
import { CandidatesController } from './candidates.controller';
import { CandidatesService } from './candidates.service';
import { PrismaModule } from '../../database/prisma.module';
import { AuthModule } from '../auth/auth.module';
import { BillingModule } from '../billing/billing.module';
import { CandidateJobSeekingService } from './candidate-job-seeking.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { RabbitMQModule } from '../../infrastructure/rabbitmq/rabbitmq.module';
import { CandidateEntitlementSyncConsumer } from './candidate-entitlement-sync.consumer';

@Module({
  imports: [
    PrismaModule,
    AuthModule,
    BillingModule,
    NotificationsModule,
    RabbitMQModule,
  ],
  controllers: [CandidatesController],
  providers: [
    CandidatesService,
    CandidateJobSeekingService,
    CandidateEntitlementSyncConsumer,
  ],
  exports: [CandidatesService],
})
export class CandidatesModule {}
