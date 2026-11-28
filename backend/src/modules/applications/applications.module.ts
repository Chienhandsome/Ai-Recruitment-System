import { Module } from '@nestjs/common';
import { ContractRetentionModule } from '../contracts/contract-retention.module';
import { RecruitmentContractSignedConsumer } from './contract-signed.consumer';
import { ApplicationsController } from './applications.controller';
import { ApplicationsService } from './applications.service';
import { ApplicationsConsumer } from './applications.consumer';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { RabbitMQModule } from '../../infrastructure/rabbitmq/rabbitmq.module';
import { ApplicationEvaluationService } from './application-evaluation.service';
import { RetryApplicationEvaluationsUseCase } from './retry-application-evaluations.use-case';
import { ApplicationAccessService } from './application-access.service';
import { BillingModule } from '../billing/billing.module';
import { EvaluationModule } from '../evaluation/evaluation.module';
import { SupabaseModule } from '../../infrastructure/supabase/supabase.module';
import { AiServiceWakeupService } from '../../infrastructure/ai/ai-service-wakeup.service';

@Module({
  imports: [
    ContractRetentionModule,
    AuthModule,
    RabbitMQModule,
    NotificationsModule,
    BillingModule,
    EvaluationModule,
    SupabaseModule,
  ],
  controllers: [ApplicationsController],
  providers: [
    ApplicationsService,
    ApplicationsConsumer,
    RecruitmentContractSignedConsumer,
    ApplicationEvaluationService,
    AiServiceWakeupService,
    RetryApplicationEvaluationsUseCase,
    ApplicationAccessService,
  ],
  exports: [
    ApplicationsService,
    ApplicationsConsumer,
    ApplicationAccessService,
  ],
})
export class ApplicationsModule {}
