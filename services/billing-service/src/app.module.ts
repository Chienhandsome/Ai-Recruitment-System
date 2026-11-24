import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { InternalTokenGuard } from './auth/internal-token.guard';
import { RolesGuard } from './auth/roles.guard';
import { SupabaseJwtGuard } from './auth/supabase-jwt.guard';
import { BillingController, PublicBillingController } from './billing/billing.controller';
import { BillingService } from './billing/billing.service';
import { MockPaymentProvider } from './billing/payment/mock-payment.provider';
import { PAYMENT_PROVIDER } from './billing/payment/payment-provider.interface';
import { PayosPaymentProvider } from './billing/payment/payos-payment.provider';
import { CoreClient } from './core-client/core.client';
import { PrismaService } from './database/prisma.service';
import { EntitlementsService } from './entitlements/entitlements.service';
import { HealthController } from './health/health.controller';
import { InternalBillingController } from './internal/internal-billing.controller';
import { BillingMessagingService } from './messaging/billing-messaging.service';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true })],
  controllers: [
    PublicBillingController,
    BillingController,
    InternalBillingController,
    HealthController,
  ],
  providers: [
    PrismaService,
    SupabaseJwtGuard,
    RolesGuard,
    InternalTokenGuard,
    CoreClient,
    EntitlementsService,
    BillingService,
    BillingMessagingService,
    PayosPaymentProvider,
    MockPaymentProvider,
    {
      provide: PAYMENT_PROVIDER,
      useFactory: (payos: PayosPaymentProvider, mock: MockPaymentProvider) =>
        payos.isConfigured() ? payos : mock,
      inject: [PayosPaymentProvider, MockPaymentProvider],
    },
  ],
})
export class AppModule {}
