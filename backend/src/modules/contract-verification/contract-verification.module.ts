import { Module } from '@nestjs/common';
import { SupabaseModule } from '../../infrastructure/supabase/supabase.module';
import { AuthModule } from '../auth/auth.module';
import { ContractVerificationController } from './contract-verification.controller';
import { ContractVerificationService } from './contract-verification.service';

@Module({
  imports: [AuthModule, SupabaseModule],
  controllers: [ContractVerificationController],
  providers: [ContractVerificationService],
  exports: [ContractVerificationService],
})
export class ContractVerificationModule {}
