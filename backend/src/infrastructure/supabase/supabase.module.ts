import { Module } from '@nestjs/common';
import { SupabaseStorageService } from './supabase-storage.service';
import { SupabaseStorageController } from './supabase-storage.controller';
import { AuthModule } from '../../modules/auth/auth.module';

@Module({
  imports: [AuthModule],
  controllers: [SupabaseStorageController],
  providers: [SupabaseStorageService],
  exports: [SupabaseStorageService],
})
export class SupabaseModule {}
