import {
  Body,
  Controller,
  Get,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { VerificationKind, VerificationStatus } from '@prisma/client';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import type { AuthenticatedUser } from '../auth/auth.types';
import { ContractVerificationService } from './contract-verification.service';

enum Decision {
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  REVOKED = 'REVOKED',
}

@Controller('contract-verification')
@UseGuards(SupabaseAuthGuard, RolesGuard)
export class ContractVerificationController {
  constructor(private readonly verification: ContractVerificationService) {}

  @Get('admin/queue')
  @Roles('ADMIN')
  queue(
    @Query('status', new ParseEnumPipe(VerificationStatus, { optional: true }))
    status?: VerificationStatus,
  ) {
    return this.verification.queue(status ?? 'PENDING');
  }

  @Post('admin/:id/:decision')
  @Roles('ADMIN')
  review(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('decision', new ParseEnumPipe(Decision)) decision: Decision,
    @Body('reason') reason: unknown,
  ) {
    return this.verification.review(id, user.id, decision, reason);
  }

  @Get('admin/:id/document')
  @Roles('ADMIN')
  reviewDocument(@Param('id', ParseUUIDPipe) id: string) {
    return this.verification.document(id);
  }

  @Get('mine/:id/document')
  @Roles('CANDIDATE', 'RECRUITER')
  ownDocument(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.verification.document(id, user.id);
  }

  @Get('mine/:kind')
  @Roles('CANDIDATE', 'RECRUITER')
  status(
    @CurrentUser() user: AuthenticatedUser,
    @Param('kind', new ParseEnumPipe(VerificationKind)) kind: VerificationKind,
  ) {
    return this.verification.status(user.id, kind);
  }

  @Post('mine/:kind')
  @Roles('CANDIDATE', 'RECRUITER')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }),
  )
  submit(
    @CurrentUser() user: AuthenticatedUser,
    @Param('kind', new ParseEnumPipe(VerificationKind)) kind: VerificationKind,
    @Body() input: Record<string, unknown>,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.verification.submit(user.id, kind, input, file);
  }
}
