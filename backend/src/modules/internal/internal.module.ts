import { Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma.module';
import { InternalTokenGuard } from '../../common/guards/internal-token.guard';
import { BillingModule } from '../billing/billing.module';
import { InternalBillingContextController } from './internal-billing-context.controller';

/** Internal (service-to-service) API that core exposes to other microservices. */
@Module({
  imports: [PrismaModule, BillingModule],
  controllers: [InternalBillingContextController],
  providers: [InternalTokenGuard],
})
export class InternalModule {}
