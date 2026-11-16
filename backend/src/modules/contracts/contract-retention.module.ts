import { Module } from '@nestjs/common';
import { ContractRetentionService } from './contract-retention.service';

@Module({
  providers: [ContractRetentionService],
  exports: [ContractRetentionService],
})
export class ContractRetentionModule {}
