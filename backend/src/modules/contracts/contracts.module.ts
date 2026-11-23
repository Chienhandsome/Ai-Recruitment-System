import { Module } from '@nestjs/common';
import { ContractsOfferAcceptedConsumer } from './offer-accepted.consumer';
import { RabbitMQModule } from '../../infrastructure/rabbitmq/rabbitmq.module';
import { ContractSignedOutboxService } from './contract-signed-outbox.service';
import { ContractsController } from './contracts.controller';
import { ContractsService } from './contracts.service';
import { ContractPdfGeneratorService } from './contract-pdf-generator.service';
import { AuthModule } from '../auth/auth.module';
import { ApplicationsModule } from '../applications/applications.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { EmailModule } from '../../infrastructure/email/email.module';
import { SupabaseModule } from '../../infrastructure/supabase/supabase.module';
import { BillingModule } from '../billing/billing.module';

import { ContractVerificationModule } from '../contract-verification/contract-verification.module';

import { SmartCaController } from './smartca/smartca.controller';
import { SmartCaService } from './smartca/smartca.service';
import { SmartCaGateway } from './smartca/smartca.gateway';
import { SmartCaPdfVerifier } from './smartca/smartca-pdf-verifier.service';

@Module({
  imports: [AuthModule, RabbitMQModule, ApplicationsModule, NotificationsModule, EmailModule, SupabaseModule, ContractVerificationModule, BillingModule],
  controllers: [ContractsController, SmartCaController],
  providers: [ContractsService, ContractPdfGeneratorService, ContractsOfferAcceptedConsumer, ContractSignedOutboxService, SmartCaService, SmartCaGateway, SmartCaPdfVerifier],
  exports: [ContractsService],
})
export class ContractsModule {}
