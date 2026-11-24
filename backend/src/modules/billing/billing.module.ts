import { Module } from '@nestjs/common';
import { TalentPoolController } from './billing.controller';
import { EntitlementsService } from './entitlements.service';
import { TalentPoolService } from './talent-pool.service';
import { PrismaModule } from '../../database/prisma.module';
import { AuthModule } from '../auth/auth.module';
import { SupabaseModule } from '../../infrastructure/supabase/supabase.module';
import { RabbitMQModule } from '../../infrastructure/rabbitmq/rabbitmq.module';
import { BillingClient } from '../../infrastructure/billing/billing.client';
import { TalentResumeService } from './talent-resume.service';

/**
 * Core side of billing after the split: the EntitlementsService facade
 * (backed by billing-service), the BillingClient, and the talent pool.
 */
@Module({
  imports: [PrismaModule, AuthModule, SupabaseModule, RabbitMQModule],
  controllers: [TalentPoolController],
  providers: [
    EntitlementsService,
    BillingClient,
    TalentPoolService,
    TalentResumeService,
  ],
  exports: [EntitlementsService, BillingClient, TalentPoolService],
})
export class BillingModule {}
