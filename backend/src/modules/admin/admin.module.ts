import { Module } from '@nestjs/common';
import { ContractRetentionModule } from '../contracts/contract-retention.module';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';
import { AuditLoggerService } from './audit-logger.service';
import { AuthModule } from '../auth/auth.module';
import { BillingModule } from '../billing/billing.module';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [ContractRetentionModule, AuthModule, BillingModule, NotificationsModule],
  controllers: [AdminController],
  providers: [AdminService, AuditLoggerService],
  exports: [AdminService, AuditLoggerService],
})
export class AdminModule {}
