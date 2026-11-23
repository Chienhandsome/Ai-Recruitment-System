import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import * as path from 'path';
import {
  ContractSigningMethod,
  ContractStatus,
  WarrantyClaimStatus,
} from '@prisma/client';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { ContractsService } from './contracts.service';
import { CreateContractDto } from './dto/create-contract.dto';
import { UpdateContractDto } from './dto/update-contract.dto';
import { CandidateFeedbackDto, ContractVersionDto } from './dto/candidate-feedback.dto';
import {
  ESignContractDto,
  RequestContractOtpDto,
} from './dto/sign-contract.dto';
import {
  ClaimWarrantyDto,
  CandidateWarrantyFeedbackDto,
  AdminResolveWarrantyDto,
} from './dto/claim-warranty.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import type { AuthenticatedUser } from '../auth/auth.types';

@ApiTags('Contracts')
@ApiBearerAuth()
@UseGuards(SupabaseAuthGuard, RolesGuard)
@Controller('contracts')
export class ContractsController {
  constructor(private readonly contractsService: ContractsService) {}

  @Post()
  @Roles('RECRUITER')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create initial contract draft from application/offer' })
  @ApiResponse({ status: 201, description: 'Contract draft created' })
  createContract(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateContractDto,
  ) {
    return this.contractsService.createContract(user.id, dto);
  }

  @Post('upload-template-pdf')
  @Roles('RECRUITER')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Recruiter uploads custom contract PDF template (max 15MB)' })
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 15 * 1024 * 1024 },
      fileFilter: (_req, file, cb) => {
        const ext = path.extname(file.originalname || '').toLowerCase();
        const mime = (file.mimetype || '').split(';')[0].trim().toLowerCase();
        if (ext !== '.pdf' || mime !== 'application/pdf') {
          return cb(
            new BadRequestException(
              'Chỉ chấp nhận định dạng tệp PDF (application/pdf) cho mẫu hợp đồng tải lên.',
            ),
            false,
          );
        }
        return cb(null, true);
      },
    }),
  )
  uploadCustomContractPdf(
    @CurrentUser() user: AuthenticatedUser,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.contractsService.uploadCustomContractPdf(user.id, file);
  }

  @Get('template-pdf/:uploaderId/:fileName')
  @Roles('RECRUITER', 'CANDIDATE', 'ADMIN')
  @ApiOperation({ summary: 'Stream custom contract PDF template securely to authorized participants' })
  streamTemplatePdf(
    @CurrentUser() user: AuthenticatedUser,
    @Param('uploaderId', ParseUUIDPipe) uploaderId: string,
    @Param('fileName') fileName: string,
    @Res() res: Response,
  ) {
    return this.contractsService.streamTemplatePdf(user.id, uploaderId, fileName, res);
  }

  @Get(':id/download-pdf')
  @Roles('RECRUITER', 'CANDIDATE', 'ADMIN')
  @ApiOperation({ summary: 'Download or preview standardized A4 contract PDF' })
  downloadContractPdf(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ) {
    return this.contractsService.downloadContractPdf(user.id, id, res);
  }

  @Get('application/:applicationId')
  @Roles('RECRUITER', 'CANDIDATE', 'ADMIN')
  @ApiOperation({ summary: 'Get contract details for an application' })
  getContractByApplication(
    @CurrentUser() user: AuthenticatedUser,
    @Param('applicationId', ParseUUIDPipe) applicationId: string,
  ) {
    return this.contractsService.getContractByApplication(user.id, applicationId);
  }

  @Get('admin/all')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Admin: Get all contracts with forensic filters' })
  getAdminContracts(
    @Query('search') search?: string,
    @Query('signingMethod') signingMethod?: ContractSigningMethod,
    @Query('status') status?: ContractStatus,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    return this.contractsService.getAdminContracts({
      search,
      signingMethod,
      status,
      page,
      limit,
      dateFrom,
      dateTo,
    });
  }

  @Get('admin/scans/pending')
  @Roles('ADMIN')
  listPendingScans() {
    return this.contractsService.listPendingScans();
  }

  @Post('admin/scans/:reviewId/decision')
  @Roles('ADMIN')
  reviewSignedScan(
    @CurrentUser() user: AuthenticatedUser,
    @Param('reviewId', ParseUUIDPipe) reviewId: string,
    @Body('approved') approved: unknown,
    @Body('reason') reason: unknown,
  ) {
    if (typeof approved !== 'boolean') throw new BadRequestException('Quyết định duyệt không hợp lệ.');
    return this.contractsService.reviewSignedScan(user.id, reviewId, approved, reason);
  }

  @Get('admin/scans/:reviewId/:contractId/:pageNumber')
  @Roles('ADMIN')
  viewPendingScan(
    @CurrentUser() user: AuthenticatedUser,
    @Param('reviewId', ParseUUIDPipe) reviewId: string,
    @Param('contractId', ParseUUIDPipe) contractId: string,
    @Param('pageNumber', ParseIntPipe) pageNumber: number,
    @Res() res: Response,
  ) {
    return this.contractsService.streamScanPage(user.id, contractId, pageNumber, res, reviewId);
  }

  @Get('admin/:id/forensics')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Admin: Get in-depth contract forensic investigation dossier' })
  getContractForensics(
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.contractsService.getContractForensics(id);
  }

  @Get('admin/warranty-claims')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Admin: Get all B2B recruitment warranty claims with filters and metrics' })
  getAdminWarrantyClaims(
    @Query('status') status?: WarrantyClaimStatus,
    @Query('search') search?: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    return this.contractsService.getAdminWarrantyClaims({
      status,
      search,
      page,
      limit,
      dateFrom,
      dateTo,
    });
  }

  @Get('admin/warranty-claims/:claimId')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Admin: Get single recruitment warranty claim detail with full contract dossier' })
  getAdminWarrantyClaimDetail(
    @Param('claimId', ParseUUIDPipe) claimId: string,
  ) {
    return this.contractsService.getAdminWarrantyClaimDetail(claimId);
  }

  @Post('admin/warranty-claims/:claimId/approve')
  @Roles('ADMIN')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Admin: Approve recruitment warranty claim, reimburse +1 CV credit and extend job' })
  adminApproveWarranty(
    @CurrentUser() user: AuthenticatedUser,
    @Param('claimId', ParseUUIDPipe) claimId: string,
    @Body() dto: AdminResolveWarrantyDto,
  ) {
    return this.contractsService.adminApproveWarranty(user.id, claimId, dto);
  }

  @Post('admin/warranty-claims/:claimId/reject')
  @Roles('ADMIN')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Admin: Reject recruitment warranty claim with justification' })
  adminRejectWarranty(
    @CurrentUser() user: AuthenticatedUser,
    @Param('claimId', ParseUUIDPipe) claimId: string,
    @Body() dto: AdminResolveWarrantyDto,
  ) {
    return this.contractsService.adminRejectWarranty(user.id, claimId, dto);
  }

  @Get('my')
  @Roles('CANDIDATE')
  @ApiOperation({ summary: 'Candidate: Get all contracts for current candidate' })
  getMyContracts(@CurrentUser() user: AuthenticatedUser) {
    return this.contractsService.getMyContracts(user.id);
  }

  @Get(':id/download-signed')
  @Roles('CANDIDATE', 'RECRUITER', 'ADMIN')
  @ApiOperation({ summary: 'Download executed signed contract PDF' })
  downloadSignedContract(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ) {
    return this.contractsService.downloadSignedContract(user.id, id, res);
  }

  @Get(':id')
  @Roles('RECRUITER', 'CANDIDATE', 'ADMIN')
  @ApiOperation({ summary: 'Get contract by contract ID' })
  getContractById(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.contractsService.getContractById(user.id, id);
  }

  @Patch(':id')
  @Roles('RECRUITER')
  @ApiOperation({ summary: 'Update contract draft terms (Recruiter only)' })
  updateContract(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateContractDto,
  ) {
    return this.contractsService.updateContract(user.id, id, dto);
  }

  @Post(':id/send')
  @Roles('RECRUITER')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Send contract draft to candidate for review' })
  sendContract(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ContractVersionDto,
  ) {
    return this.contractsService.sendContract(user.id, id, dto.expectedVersion);
  }

  @Post(':id/request-revision')
  @Roles('CANDIDATE')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Candidate requests contract revisions with note' })
  requestRevision(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CandidateFeedbackDto,
  ) {
    return this.contractsService.requestRevision(user.id, id, dto);
  }

  @Post(':id/approve')
  @Roles('CANDIDATE')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Candidate approves contract terms' })
  approveContract(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ContractVersionDto,
  ) {
    return this.contractsService.approveContract(user.id, id, dto.expectedVersion);
  }

  @Post(':id/upload-signed')
  @Roles('RECRUITER')
  @ApiOperation({ summary: 'Legacy scan upload endpoint' })
  uploadSignedContract() {
    throw new BadRequestException('Vui lòng tải tệp scan trực tiếp để admin đối chiếu.');
  }

  @Post(':id/upload-signed-scan')
  @Roles('RECRUITER')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Recruiter uploads signed scanned contract images/files (multiple pages)' })
  @UseInterceptors(
    FilesInterceptor('files', 20, {
      limits: { fileSize: 15 * 1024 * 1024 }, // 15MB per file
    }),
  )
  uploadSignedScanFiles(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFiles() files: Express.Multer.File[],
    @Body('note') note: string,
    @Req() req: Request,
  ) {
    if (!files || files.length === 0) {
      throw new BadRequestException('Vui lòng chọn ít nhất một file ảnh hoặc PDF bản scan hợp đồng.');
    }

    const rawIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || req.socket?.remoteAddress || '127.0.0.1';
    const userAgent = (req.headers['user-agent'] as string) || 'Web Browser';

    return this.contractsService.uploadSignedContractFiles(user.id, id, files, note, {
      ip: rawIp,
      userAgent,
    });
  }

  @Get(':id/scan-page/:pageNumber')
  @Roles('RECRUITER', 'CANDIDATE', 'ADMIN')
  @ApiOperation({ summary: 'Serve an individual page image of a scanned contract' })
  getScanPage(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('pageNumber', ParseIntPipe) pageNumber: number,
    @Res() res: Response,
  ) {
    return this.contractsService.streamScanPage(user.id, id, pageNumber, res);
  }

  @Get(':id/signing-readiness')
  @Roles('CANDIDATE', 'RECRUITER')
  signingReadiness(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.contractsService.signingReadiness(user.id, id);
  }

  @Post(':id/request-otp')
  @Roles('RECRUITER', 'CANDIDATE')
  @Throttle({ short: { ttl: 10_000, limit: 2 }, medium: { ttl: 60_000, limit: 5 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Request 6-digit OTP code to verify signer identity before e-signing' })
  requestContractOtp(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RequestContractOtpDto,
  ) {
    return this.contractsService.requestContractOtp(user.id, id, dto?.email);
  }

  @Post(':id/e-sign')
  @Roles('RECRUITER', 'CANDIDATE')
  @Throttle({ short: { ttl: 10_000, limit: 3 }, medium: { ttl: 60_000, limit: 10 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Sign contract electronically with digital signature & OTP verification (DocuSign Model)' })
  eSignContract(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ESignContractDto,
    @Req() req: Request,
  ) {
    const rawIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || req.socket?.remoteAddress || '127.0.0.1';
    const userAgent = (req.headers['user-agent'] as string) || 'Web Browser';

    return this.contractsService.eSignContract(user.id, id, dto, {
      ip: rawIp,
      userAgent,
    });
  }

  @Public()
  @Get('verify/:contractNumber')
  @Throttle({ short: { ttl: 10_000, limit: 5 }, medium: { ttl: 60_000, limit: 20 } })
  @ApiOperation({ summary: 'Public contract signing status' })
  verifyContract(
    @Param('contractNumber') contractNumber: string,
  ) {
    return this.contractsService.verifyContractPublic(contractNumber);
  }

  @Get(':id/warranty/status')
  @Roles('RECRUITER', 'CANDIDATE', 'ADMIN')
  @ApiOperation({ summary: 'Check recruitment warranty status and eligibility for a signed contract' })
  getWarrantyStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.contractsService.getWarrantyStatus(user.id, id);
  }

  @Post(':id/warranty/claim')
  @Roles('RECRUITER')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Submit a recruitment warranty claim (No-Show or Early Resignation within 30 days)' })
  claimWarranty(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ClaimWarrantyDto,
  ) {
    return this.contractsService.claimWarranty(user.id, id, dto);
  }

  @Post(':id/warranty/candidate-feedback')
  @Roles('CANDIDATE')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Candidate submits counter-explanation or confirmation regarding warranty claim' })
  candidateRespondWarranty(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CandidateWarrantyFeedbackDto,
  ) {
    return this.contractsService.candidateRespondWarranty(user.id, id, dto);
  }
}
