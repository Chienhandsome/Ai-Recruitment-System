import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { SkipThrottle } from '@nestjs/throttler';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Public } from '../../auth/decorators/public.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { SupabaseAuthGuard } from '../../auth/guards/supabase-auth.guard';
import type { AuthenticatedUser } from '../../auth/auth.types';
import { SmartCaGateway } from './smartca.gateway';
import { SmartCaService } from './smartca.service';

@Controller('contracts/smartca')
@UseGuards(SupabaseAuthGuard, RolesGuard)
export class SmartCaController {
  constructor(
    private readonly service: SmartCaService,
    private readonly gateway: SmartCaGateway,
  ) {}

  @Get('availability')
  @Roles('RECRUITER', 'CANDIDATE', 'ADMIN')
  availability() {
    return { enabled: this.gateway.enabled, mock: this.gateway.mock };
  }

  @Post('pdf')
  @Roles('RECRUITER')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 15 * 1024 * 1024 } }),
  )
  upload(
    @CurrentUser() user: AuthenticatedUser,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.service.upload(user.id, file);
  }

  @Public()
  @Get('oauth/callback')
  @Header('Cache-Control', 'no-store')
  @Header('Content-Type', 'text/plain; charset=utf-8')
  async oauthCallback(
    @Query('code') code?: string,
    @Query('state') state?: string,
  ) {
    await this.service.callback(code, state);
    return 'Đã kết nối VNPT SmartCA. Quay lại cửa sổ hợp đồng để tiếp tục.';
  }

  @Public()
  @Post('notify')
  @SkipThrottle()
  @HttpCode(204)
  async notify(
    @Body('refTranId', ParseUUIDPipe) refTranId: string,
    @Body('tranId') tranId: string,
  ) {
    await this.service.notify(refTranId, tranId);
  }

  @Post('admin/reconcile/:attemptId')
  @Roles('ADMIN')
  @HttpCode(204)
  async reconcile(
    @Param('attemptId', ParseUUIDPipe) attemptId: string,
    @Body('tranId') tranId: string,
  ) {
    if (typeof tranId !== 'string' || !tranId.trim() || tranId.length > 200) {
      throw new BadRequestException('Mã giao dịch VNPT không hợp lệ.');
    }
    await this.service.recover(attemptId, tranId.trim());
  }

  @Post('admin/reconcile/:attemptId/close-rejected-pdf')
  @Roles('ADMIN')
  @HttpCode(204)
  async closeRejectedPdf(
    @CurrentUser() user: AuthenticatedUser,
    @Param('attemptId', ParseUUIDPipe) attemptId: string,
    @Body('tranId') tranId: unknown,
    @Body('note') note: unknown,
  ) {
    if (typeof tranId !== 'string' || !tranId.trim() || tranId.length > 200) {
      throw new BadRequestException('Mã giao dịch VNPT không hợp lệ.');
    }
    if (typeof note !== 'string' || !note.trim() || note.length > 500) {
      throw new BadRequestException('Ghi kết quả đối soát với VNPT, tối đa 500 ký tự.');
    }
    await this.service.closeRejectedPdf(user.id, attemptId, tranId.trim(), note.trim());
  }

  @Post('admin/bindings/:userId')
  @Roles('ADMIN')
  bind(
    @CurrentUser() user: AuthenticatedUser,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body('fingerprint') fingerprint: string,
    @Body('approved') approved: boolean,
  ) {
    if (typeof fingerprint !== 'string' || typeof approved !== 'boolean')
      throw new BadRequestException();
    return this.service.bind(
      user.id,
      userId,
      fingerprint.trim().toLowerCase(),
      approved,
    );
  }

  @Get(':id/pdf')
  @Roles('RECRUITER', 'CANDIDATE', 'ADMIN')
  pdf(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.url(user.id, id);
  }

  @Get(':id/status')
  @Roles('RECRUITER', 'CANDIDATE', 'ADMIN')
  status(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.status(user.id, id);
  }

  @Post(':id/connect')
  @Roles('RECRUITER', 'CANDIDATE')
  connect(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.connect(user.id, id);
  }

  @Get(':id/credentials')
  @Roles('RECRUITER', 'CANDIDATE')
  credentials(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.credentials(user.id, id);
  }

  @Post(':id/attempts')
  @Roles('RECRUITER', 'CANDIDATE')
  start(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body('credentialId') credentialId: string,
    @Body('accepted') accepted: boolean,
  ) {
    return this.service.start(user.id, id, credentialId, accepted);
  }

  @Post(':id/attempts/:attemptId/refresh')
  @Roles('RECRUITER', 'CANDIDATE')
  refresh(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('attemptId', ParseUUIDPipe) attemptId: string,
  ) {
    return this.service.refresh(user.id, id, attemptId);
  }
}
