import { Module } from '@nestjs/common';
import { ApplicationsModule } from '../applications/applications.module';
import { SupabaseModule } from '../../infrastructure/supabase/supabase.module';
import { AuthModule } from '../auth/auth.module';
import { ContractVerificationController } from './contract-verification.controller';
import { ContractVerificationService } from './contract-verification.service';

@Module({
  imports: [ApplicationsModule, AuthModule, SupabaseModule],
  controllers: [ContractVerificationController],
  providers: [ContractVerificationService],
  exports: [ContractVerificationService],
})
export class ContractVerificationModule {}
