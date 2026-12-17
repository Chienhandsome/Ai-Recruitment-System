import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import type { Response } from 'express';
import {
  ApplicationStage,
  ContractSigningMethod,
  type Contract,
  ContractStatus,
  ContractType,
  HrDecision,
  JobCloseReason,
  JobStatus,
  OfferStatus,
  Prisma,
  WarrantyClaimStatus,
  WarrantyCompensationType,
  WarrantyReason,
} from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { ApplicationAccessService } from '../applications/application-access.service';
import { NotificationsService } from '../notifications/notifications.service';
import { EmailService } from '../../infrastructure/email/email.service';
import { SupabaseStorageService } from '../../infrastructure/supabase/supabase-storage.service';
import { EntitlementsService } from '../billing/entitlements.service';
import { CreateContractDto } from './dto/create-contract.dto';
import { UpdateContractDto } from './dto/update-contract.dto';
import { CandidateFeedbackDto } from './dto/candidate-feedback.dto';
import { ESignContractDto } from './dto/sign-contract.dto';
import {
  ClaimWarrantyDto,
  CandidateWarrantyFeedbackDto,
  AdminResolveWarrantyDto,
} from './dto/claim-warranty.dto';

import { ContractVerificationService } from '../contract-verification/contract-verification.service';

import { SmartCaGateway } from './smartca/smartca.gateway';
import { ContractPdfGeneratorService } from './contract-pdf-generator.service';
import { OutboxService } from '../../infrastructure/outbox/outbox.service';
import {
  BILLING_ROUTING_KEYS,
  type QuotaCreditRequestedV1,
} from '../../infrastructure/billing/billing-contracts';

type PendingScan = {
  certificate: {
    sha256Hash: string;
    manualScan: { signedPdfUrl: string; pages?: unknown[] };
    candidate?: { name: string };
    employer?: { company: string; recruiterName: string };
  };
  evidence?: Awaited<ReturnType<ContractVerificationService['signingEvidence']>>;
  version: number;
  updatedAt: string;
  revisionId?: string | null;
};

@Injectable()
export class ContractsService {
  private readonly logger = new Logger(ContractsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly accessService: ApplicationAccessService,
    private readonly notificationsService: NotificationsService,
    private readonly emailService: EmailService,
    @Optional() private readonly supabaseStorage?: SupabaseStorageService,
    @Optional() private readonly verification?: ContractVerificationService,
    @Optional() private readonly entitlementsService?: EntitlementsService,
    @Optional() private readonly smartCa?: SmartCaGateway,
    @Optional() private readonly pdfGenerator?: ContractPdfGeneratorService,
    @Optional() private readonly outbox?: OutboxService,
  ) {}

  /**
   * Enforce Vietnam Labor Code 2019 (BLLĐ 2019) legal constraints on contract terms.
   */
  private validateContractLegalRules(params: {
    contractType: ContractType;
    salary: number;
    startDate: Date;
    endDate: Date | null;
    probationPeriodMonths?: number | null;
    probationSalaryRate?: number | null;
  }) {
    const { contractType, salary, startDate, endDate, probationPeriodMonths, probationSalaryRate } = params;

    if (Number.isNaN(startDate.getTime())) {
      throw new BadRequestException('Ngày bắt đầu hiệu lực hợp đồng không hợp lệ.');
    }

    if (contractType !== ContractType.INTERNSHIP && (!Number.isFinite(salary) || salary <= 0)) {
      throw new BadRequestException('Mức lương chính thức phải lớn hơn 0 đối với hợp đồng lao động / thử việc.');
    }
    if (contractType === ContractType.INTERNSHIP && (!Number.isFinite(salary) || salary < 0)) {
      throw new BadRequestException('Mức hỗ trợ thực tập không được nhỏ hơn 0.');
    }

    if (endDate) {
      if (Number.isNaN(endDate.getTime())) {
        throw new BadRequestException('Ngày kết thúc hợp đồng không hợp lệ.');
      }
      if (endDate.getTime() <= startDate.getTime()) {
        throw new BadRequestException('Ngày kết thúc hợp đồng phải sau ngày bắt đầu hiệu lực.');
      }

      const diffDays = (endDate.getTime() - startDate.getTime()) / (24 * 60 * 60 * 1000);

      // Điều 20 BLLĐ 2019: HĐLĐ xác định thời hạn tối đa 36 tháng (~1096 ngày)
      if (contractType === ContractType.FIXED_TERM && diffDays > 36 * 31) {
        throw new BadRequestException(
          'Theo Điều 20 Bộ luật Lao động 2019, hợp đồng lao động xác định thời hạn không được vượt quá 36 tháng.',
        );
      }

      // Điều 25 BLLĐ 2019: Hợp đồng thử việc tối đa 180 ngày
      if (contractType === ContractType.PROBATION && diffDays > 180) {
        throw new BadRequestException(
          'Theo Điều 25 Bộ luật Lao động 2019, thời gian thử việc không được vượt quá 180 ngày.',
        );
      }
    }

    if (probationPeriodMonths !== undefined && probationPeriodMonths !== null) {
      if (probationPeriodMonths < 0 || probationPeriodMonths > 6) {
        throw new BadRequestException('Thời gian thử việc không được vượt quá 6 tháng (Điều 25 BLLĐ 2019).');
      }
    }

    if (probationSalaryRate !== undefined && probationSalaryRate !== null) {
      if (probationSalaryRate < 85 || probationSalaryRate > 100) {
        throw new BadRequestException('Tiền lương thử việc phải ít nhất bằng 85% mức lương chính thức (Điều 26 BLLĐ 2019).');
      }
    }
  }

  /**
   * Generate or serve standardized A4 PDF for an authorized participant.
   */
  async downloadContractPdf(userId: string, contractId: string, res: Response) {
    const context = await this.findContractWithAccess(userId, contractId);
    const contract = context.contract as any;

    const generator = this.pdfGenerator ?? new ContractPdfGeneratorService();
    const company = contract.application?.job?.recruiter?.company;
    const recruiterUser = contract.application?.job?.recruiter?.user;
    const candidate = contract.application?.candidate;

    const pdfBuffer = await generator.generateA4Pdf({
      contractNumber: contract.contractNumber,
      publicLookupCode: contract.publicLookupCode,
      status: contract.status,
      contractType: contract.contractType,
      signingMethod: contract.signingMethod,
      jobTitle: contract.jobTitle,
      salary: Number(contract.salary ?? 0),
      currency: contract.currency,
      startDate: contract.startDate,
      endDate: contract.endDate,
      workType: contract.workType,
      workLocation: contract.workLocation,
      workingHours: contract.workingHours,
      probationPeriodMonths: contract.probationPeriodMonths,
      probationSalaryRate: contract.probationSalaryRate,
      benefits: contract.benefits,
      customTerms: contract.customTerms,
      candidateSignedAt: contract.candidateSignedAt,
      employerSignedAt: contract.employerSignedAt,
      pdfSha256Hash: contract.pdfSha256Hash,
      companyName: company?.name ?? contract.adminCompanyName,
      companyTaxCode: company?.taxCode,
      companyAddress: company?.address,
      employerRepName: recruiterUser?.fullName,
      candidateName: candidate?.fullName ?? contract.adminCandidateName,
      candidateEmail: candidate?.email ?? contract.adminCandidateEmail,
      candidatePhone: candidate?.phone,
    });

    const safeFileName = `${(contract.contractNumber || 'contract').replace(/[^a-zA-Z0-9._-]/g, '_')}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `inline; filename="${safeFileName}"`);
    res.setHeader('Content-Length', pdfBuffer.length);
    return res.send(pdfBuffer);
  }

  private async assertSmartCaDraft(userId: string, pdfId?: string | null) {
    this.smartCa?.assertEnabled();
    const pdf = pdfId && /^smartca:[0-9a-f-]{36}$/i.test(pdfId)
      ? await this.prisma.smartCaPdf.findFirst({ where: { id: pdfId.slice(8), ownerId: userId } }) : null;
    if (!pdf) {
      throw new BadRequestException('Hãy tải PDF riêng tư dành cho SmartCA lên trước.');
    }
    return pdf;
  }

  private smartCaTermsKey(contract: Contract) {
    return crypto.createHash('sha256')
      .update(`${contract.version}:${this.signingTermsKey(contract)}`).digest('hex');
  }

  async smartCaContext(userId: string, contractId: string) {
    const context = await this.findContractWithAccess(userId, contractId);
    if (context.contract.signingMethod !== ContractSigningMethod.SMARTCA) {
      throw new BadRequestException('Hợp đồng này không dùng SmartCA.');
    }
    const side = context.isCandidate ? 'CANDIDATE' : context.isEmployerSigner ? 'EMPLOYER' : null;
    return { ...context, side, termsKey: this.smartCaTermsKey(context.contract) };
  }

  async smartCaSigningContext(userId: string, contractId: string) {
    this.smartCa?.assertEnabled();
    const context = await this.smartCaContext(userId, contractId);
    if (!context.side) throw new ForbiddenException('Bạn không phải người ký hợp đồng.');
    if (context.contract.status !== ContractStatus.APPROVED) {
      throw new ConflictException('Ứng viên cần đồng ý với bản PDF trước khi ký.');
    }
    const revision = await this.approvedRevision(context.contract);
    const review = await this.prisma.contractHistory.findFirst({
      where: { contractId, action: 'SENT_FOR_REVIEW' },
      orderBy: { createdAt: 'desc' },
      select: { snapshot: true },
    });
    const reviewed = review?.snapshot as { termsKey?: string } | null | undefined;
    if (reviewed?.termsKey !== context.termsKey) {
      throw new ConflictException('Bản PDF hiện tại chưa được gửi duyệt cùng điều khoản.');
    }
    const recruiterId = context.contract.application.job.recruiter?.userId;
    if (!recruiterId) throw new ConflictException('Hợp đồng chưa có người ký phía doanh nghiệp.');
    await this.verifyElectronicSigningEntitlement(recruiterId);
    const evidence = await this.verification!.signingEvidence(
      this.prisma, context.contract.application, context.side === 'EMPLOYER' ? userId : undefined,
    );
    return { ...context, side: context.side, evidence, sourcePdfHash: revision?.sourcePdfHash };
  }

  async commitSmartCaSignature(
    tx: Prisma.TransactionClient,
    attempt: { contractId: string; userId: string; side: string; termsKey: string; id: string; outputSha256: string; evidence: Prisma.JsonValue },
  ) {
    const contract = await tx.contract.findUniqueOrThrow({
      where: { id: attempt.contractId },
      include: { application: { include: { candidate: true, job: { include: { recruiter: { include: { company: true } } } } } } },
    });
    if (contract.signingMethod !== 'SMARTCA' || contract.status !== 'APPROVED' || this.smartCaTermsKey(contract) !== attempt.termsKey) {
      throw new ConflictException('Phiên bản hợp đồng đã thay đổi.');
    }
    const revision = await this.approvedRevision(contract, tx);
    const employer = attempt.side === 'EMPLOYER';
    const access = await this.accessService.getContractActorAccess(attempt.userId, contract.applicationId, tx);
    if (employer ? !access.isEmployerSigner : !access.isCandidate || !contract.employerSignedAt) {
      throw new ConflictException('Người ký hoặc thứ tự ký đã thay đổi.');
    }
    const evidence = await this.verification!.signingEvidence(tx, contract.application, employer ? attempt.userId : undefined, true);
    if (Object.entries(evidence).some(([key, value]) => (attempt.evidence as Record<string, unknown>)[key] !== value)) {
      throw new ConflictException('Hồ sơ xác minh đã thay đổi.');
    }
    const now = new Date();
    await tx.contract.update({
      where: { id: contract.id },
      data: employer ? { employerSignedAt: now } : {
        candidateSignedAt: now, status: ContractStatus.SIGNED, pdfSha256Hash: attempt.outputSha256,
        auditCertificate: { signingMethod: 'SMARTCA', verification: evidence, finalAttemptId: attempt.id, revisionId: revision?.id ?? null },
      },
    });
    await tx.contractHistory.create({
      data: {
        contractId: contract.id, performedByUserId: attempt.userId,
        action: employer ? 'SMARTCA_EMPLOYER_SIGNED' : 'SMARTCA_FULLY_SIGNED',
        snapshot: { attemptId: attempt.id, pdfSha256: attempt.outputSha256 },
      },
    });
    if (!employer) await this.recordContractSigned(tx, contract.id, contract.applicationId, attempt.userId);
  }

  private async verifyElectronicSigningEntitlement(recruiterUserId: string) {
    if (!this.entitlementsService) return;
    const entitlement: any = await this.entitlementsService.getEffectiveEntitlement(
      recruiterUserId,
      'EMPLOYER' as any,
    );
    const packageCode = entitlement?.packageCode ?? entitlement?.package?.code;
    if (packageCode !== 'HR_PRO' && packageCode !== 'HR_PREMIUM') {
      throw new ForbiddenException(
        'Tính năng ký hợp đồng điện tử trực tiếp trên hệ thống chỉ dành cho gói HR Pro.',
      );
    }
  }

  async uploadCustomContractPdf(userId: string, file: Express.Multer.File) {
    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new BadRequestException('Vui lòng chọn một file PDF hợp đồng hợp lệ.');
    }

    const rawExt = path.extname(file.originalname || '').toLowerCase();
    if (rawExt !== '.pdf' || file.mimetype !== 'application/pdf') {
      throw new BadRequestException(
        'Chỉ chấp nhận định dạng tệp PDF (application/pdf) cho mẫu hợp đồng tải lên.',
      );
    }

    if (file.buffer.length < 5 || file.buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
      throw new BadRequestException('Nội dung tệp không phải định dạng PDF hợp lệ.');
    }

    const sha256Hash = crypto.createHash('sha256').update(file.buffer).digest('hex');
    const parsedName = path.parse(file.originalname || 'contract.pdf').name;
    const collapsedDots = parsedName.replace(/\.{2,}/g, '.');
    const sanitizedBase = collapsedDots.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+|\.+$/g, '').trim();
    const safeOriginalName = `${sanitizedBase || 'contract'}.pdf`;
    const savedFileName = `contract_tpl_${Date.now()}_${sha256Hash.slice(0, 10)}_${safeOriginalName}`;
    const url = `/api/contracts/template-pdf/${userId}/${savedFileName}`;

    try {
      const uploadDir = fs.existsSync(path.resolve(process.cwd(), 'backend', 'uploads'))
        ? path.resolve(process.cwd(), 'backend', 'uploads', 'contracts', 'templates', userId)
        : path.resolve(process.cwd(), 'uploads', 'contracts', 'templates', userId);
      if (!fs.existsSync(uploadDir)) {
        fs.mkdirSync(uploadDir, { recursive: true });
      }
      fs.writeFileSync(path.join(uploadDir, savedFileName), file.buffer);
    } catch (err) {
      this.logger.warn(`Failed to save custom contract PDF locally: ${err}`);
    }

    if (this.supabaseStorage?.isConfigured()) {
      try {
        const bucket = process.env.SUPABASE_CONTRACTS_BUCKET || 'contracts';
        const objectPath = `templates/${userId}/${savedFileName}`;
        await this.supabaseStorage.uploadObject({
          bucket,
          objectPath,
          buffer: file.buffer,
          mimeType: file.mimetype,
          maxFileSizeMb: 15,
          allowedMimeTypes: ['application/pdf'],
          upsert: true,
          requirePrivateBucket: true,
        });
      } catch (err) {
        this.logger.warn(`Failed to upload custom contract PDF to Supabase: ${err}`);
      }
    }

    return {
      url,
      fileName: file.originalname,
      size: file.size,
      sha256Hash,
    };
  }

  async streamTemplatePdf(
    userId: string,
    uploaderId: string,
    fileName: string,
    res: Response,
  ) {
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uploaderId || !uuidRegex.test(uploaderId)) {
      throw new BadRequestException('Mã người tải lên không hợp lệ.');
    }
    if (
      !fileName ||
      typeof fileName !== 'string' ||
      fileName.includes('\0') ||
      fileName.includes('..') ||
      fileName.includes('/') ||
      fileName.includes('\\')
    ) {
      throw new BadRequestException('Tên tệp không hợp lệ.');
    }
    const safeName = path.basename(fileName);
    if (!safeName || safeName !== fileName || !safeName.toLowerCase().endsWith('.pdf')) {
      throw new BadRequestException('Tên tệp không hợp lệ.');
    }

    if (userId !== uploaderId) {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          userRoles: { select: { role: { select: { code: true } } } },
          recruiterProfile: { select: { companyId: true } },
        },
      });
      const isAdmin = user?.userRoles?.some((ur) => ur.role.code === 'ADMIN');
      if (!isAdmin) {
        const tplUrl = `/api/contracts/template-pdf/${uploaderId}/${fileName}`;
        const contracts = await this.prisma.contract.findMany({
          where: {
            OR: [
              {
                status: { not: ContractStatus.DRAFT },
                application: { candidate: { userId } },
              },
              {
                application: { job: { recruiter: { userId } } },
              },
              ...(user?.recruiterProfile?.companyId
                ? [{ application: { job: { recruiter: { companyId: user.recruiterProfile.companyId } } } }]
                : []),
            ],
          },
          select: {
            contractPdfUrl: true,
            revisions: { select: { document: true } },
          },
        });

        const isReferenced = contracts.some((c) => {
          if (c.contractPdfUrl && (c.contractPdfUrl === tplUrl || c.contractPdfUrl.includes(fileName))) {
            return true;
          }
          return c.revisions?.some((rev: any) => {
            const doc = rev?.document;
            const docPdfUrl = typeof doc === 'object' && doc !== null ? (doc as any).contractPdfUrl : null;
            return docPdfUrl && (docPdfUrl === tplUrl || docPdfUrl.includes(fileName));
          });
        });

        if (!isReferenced) {
          throw new ForbiddenException('Bạn không có quyền truy cập tệp mẫu hợp đồng này.');
        }
      }
    }

    const contentType = 'application/pdf';
    const dispositionType = 'inline';
    const sanitizedDispositionName = safeName.replace(/["\\\r\n]/g, '_');

    // Check Supabase Storage if configured
    if (this.supabaseStorage?.isConfigured()) {
      const contractsBucket = process.env.SUPABASE_CONTRACTS_BUCKET || 'contracts';
      const buffer = await this.supabaseStorage.downloadObject(
        contractsBucket,
        `templates/${uploaderId}/${safeName}`,
      );
      if (buffer) {
        res.setHeader('Content-Type', contentType);
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader(
          'Content-Disposition',
          `${dispositionType}; filename="${sanitizedDispositionName}"`,
        );
        res.setHeader('Content-Length', buffer.length);
        return res.send(buffer);
      }
    }

    // Check local disk fallback
    const candidateDirs = [
      path.resolve(process.cwd(), 'uploads', 'contracts', 'templates', uploaderId),
      path.resolve(process.cwd(), 'backend', 'uploads', 'contracts', 'templates', uploaderId),
      path.resolve(__dirname, '..', '..', '..', 'uploads', 'contracts', 'templates', uploaderId),
      path.resolve(__dirname, '..', '..', '..', 'backend', 'uploads', 'contracts', 'templates', uploaderId),
    ];

    let filePath: string | null = null;
    for (const dir of candidateDirs) {
      const resolvedDir = path.resolve(dir);
      const candidatePath = path.resolve(resolvedDir, safeName);
      if (!candidatePath.startsWith(resolvedDir + path.sep)) {
        continue;
      }
      if (fs.existsSync(candidatePath)) {
        filePath = candidatePath;
        break;
      }
    }

    if (filePath) {
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader(
        'Content-Disposition',
        `${dispositionType}; filename="${sanitizedDispositionName}"`,
      );
      if (typeof (res as any).write !== 'function' && typeof (res as any).send === 'function') {
        const buf = fs.readFileSync(filePath);
        return res.send(buf);
      }
      const stream = fs.createReadStream(filePath);
      stream.on('error', (err) => {
        this.logger.error(`Failed to stream template PDF ${safeName}: ${err.message}`);
        if (!res.headersSent) {
          res.status(500).end();
        } else {
          res.destroy();
        }
      });
      res.on('close', () => {
        if (!stream.destroyed) {
          stream.destroy();
        }
      });
      return stream.pipe(res);
    }

    throw new NotFoundException('Mẫu hợp đồng không tồn tại hoặc đã bị gỡ bỏ.');
  }

  private get verificationRequired() {
    return process.env.CONTRACT_VERIFICATION_REQUIRED === 'true';
  }

  private documentTerms(contract: Contract) {
    const {
      contractNumber, contractType, signingMethod, jobTitle, salary, salaryPeriod, currency,
      startDate, endDate, workType, workLocation, workingHours, probationPeriodMonths,
      probationSalaryRate, benefits, customTerms, contractPdfUrl,
    } = contract;
    return {
      contractNumber, contractType, signingMethod, jobTitle, salary: salary.toString(), salaryPeriod, currency,
      startDate: startDate.toISOString(), endDate: endDate?.toISOString() ?? null,
      workType, workLocation, workingHours, probationPeriodMonths,
      probationSalaryRate, benefits, customTerms, contractPdfUrl,
    };
  }

  private signingTermsKey(contract: Contract) {
    const {
      contractNumber, contractType, signingMethod, jobTitle, salary, salaryPeriod, currency,
      startDate, endDate, workType, workLocation, workingHours, probationPeriodMonths,
      probationSalaryRate, benefits, customTerms, contractPdfUrl,
    } = contract;
    return crypto.createHash('sha256').update(JSON.stringify([
      contractNumber, contractType, signingMethod, jobTitle, salary, salaryPeriod, currency,
      startDate, endDate, workType, workLocation, workingHours, probationPeriodMonths,
      probationSalaryRate, benefits, customTerms, contractPdfUrl,
    ])).digest('hex');
  }

  private latestRevision(contractId: string, db: Prisma.TransactionClient = this.prisma) {
    return db.contractRevision.findFirst({ where: { contractId }, orderBy: { version: 'desc' } });
  }

  private async approvedRevision(contract: Contract, db: Prisma.TransactionClient = this.prisma) {
    const revision = await this.latestRevision(contract.id, db);
    if (revision && (!revision.approvedAt || revision.termsHash !== this.signingTermsKey(contract))) {
      throw new ConflictException('Nội dung hợp đồng không khớp bản đã thống nhất.');
    }
    return revision;
  }

  private async contractDocument<T extends Contract & { application: object }>(contract: T) {
    if (contract.status === ContractStatus.DRAFT) return contract;
    const revision = await this.latestRevision(contract.id);
    if (!revision) return contract;

    const { application, ...terms } = revision.document as { application: object };
    return {
      ...contract,
      ...terms,
      application: { ...contract.application, ...application },
      documentRevisionId: revision.id,
      documentVersion: revision.version,
    };
  }

  /**
   * Helper: Generate unique human-readable contract number
   */
  private generateContractNumber(): string {
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    return `HDLD-${dateStr}-${randomSuffix}`;
  }

  async lockApplicationForSigning(tx: Prisma.TransactionClient, contractId: string) {
    await tx.$queryRaw`
      SELECT a.id FROM applications a
      JOIN contracts c ON c.application_id = a.id
      WHERE c.id = ${contractId} FOR UPDATE OF a
    `;
  }

  private async recordContractSigned(
    tx: Prisma.TransactionClient,
    contractId: string,
    applicationId: string,
    actorId: string,
  ) {
    const application = await tx.application.findUnique({
      where: { id: applicationId },
      select: { currentStage: true, offer: { select: { status: true } } },
    });
    if (application?.currentStage !== ApplicationStage.OFFERED
      || application.offer?.status !== OfferStatus.ACCEPTED) {
      throw new ConflictException('Hồ sơ phải ở giai đoạn đề nghị và đã chấp nhận offer để hoàn tất ký hợp đồng.');
    }
    return tx.contractSignedOutbox.create({ data: { contractId, applicationId, actorId } });
  }

  private async findContractWithAccess(userId: string, contractId: string) {
    const contract = await this.prisma.contract.findUnique({
      where: { id: contractId },
      include: {
        application: {
          include: {
            job: {
              select: {
                id: true,
                title: true,
                expiryDate: true,
                recruiterId: true,
                recruiter: {
                  select: {
                    userId: true,
                    companyId: true,
                    user: { select: { fullName: true, email: true } },
                    company: { select: { id: true, name: true, logoUrl: true, address: true } },
                  },
                },
              },
            },
            candidate: {
              select: {
                id: true,
                userId: true,
                fullName: true,
                email: true,
                phone: true,
                address: true,
                user: { select: { fullName: true, email: true } },
              },
            },
          },
        },
        offer: true,
        warrantyClaim: { omit: { adminRecruiterName: true, adminRecruiterEmail: true } },
        histories: {
          orderBy: { createdAt: 'desc' },
          take: 20,
        },
      },
    });

    if (!contract) {
      throw new NotFoundException('Hợp đồng không tồn tại.');
    }

    const access = await this.accessService.getContractActorAccess(userId, contract.applicationId);
    const { isCandidate, isRecruiter } = access;
    if (isCandidate && !isRecruiter && contract.status === ContractStatus.DRAFT) {
      throw new NotFoundException('Hợp đồng chưa được gửi.');
    }
    if (!access.isAdmin) {
      contract.histories = contract.histories.filter(({ action }) => !action.startsWith('SMARTCA_PDF_'));
    }
    return { contract, ...access };
  }

  private async assertTemplatePdfOwnership(userId: string, contractPdfUrl?: string | null) {
    if (!contractPdfUrl || typeof contractPdfUrl !== 'string') return;

    let decoded = contractPdfUrl;
    for (let i = 0; i < 3; i++) {
      try {
        const next = decodeURIComponent(decoded);
        if (next === decoded) break;
        decoded = next;
      } catch {
        break;
      }
    }

    const match =
      decoded.match(/\/api\/contracts\/template-pdf\/([^/]+)\/([^/?#]+)/i) ||
      decoded.match(/(?:^|\/)templates\/([^/]+)\/([^/?#]+)/i);

    if (match) {
      const uploaderId = match[1];
      if (uploaderId && uploaderId !== userId) {
        if (this.prisma.user?.findUnique) {
          const user = await this.prisma.user.findUnique({
            where: { id: userId },
            select: {
              userRoles: { select: { role: { select: { code: true } } } },
              recruiterProfile: { select: { companyId: true } },
            },
          });
          if (user?.userRoles?.some((ur) => ur.role.code === 'ADMIN')) {
            return;
          }
          if (user?.recruiterProfile?.companyId) {
            const uploader = await this.prisma.user.findUnique({
              where: { id: uploaderId },
              select: { recruiterProfile: { select: { companyId: true } } },
            });
            if (uploader?.recruiterProfile?.companyId === user.recruiterProfile.companyId) {
              return;
            }
          }
        }
        throw new ForbiddenException('Bạn không có quyền sử dụng mẫu hợp đồng của người dùng khác.');
      }
    }
  }

  /**
   * 1. Create contract draft from application & offer
   */
  async createContract(recruiterUserId: string, dto: CreateContractDto) {
    const source = await this.accessService.getContractDraftSource(recruiterUserId, dto.applicationId);
    const { offer, applicationId } = source;
    if (dto.offerId && dto.offerId !== offer.id) {
      throw new ConflictException('Thư mời đã thay đổi. Vui lòng tải lại hồ sơ.');
    }
    // Existing contract check
    const existing = await this.prisma.contract.findUnique({
      where: { applicationId },
    });
    if (existing) {
      throw new ConflictException('Hồ sơ đã có hợp đồng. Vui lòng tải lại để xem bản hiện tại.');
    }

    await this.assertTemplatePdfOwnership(recruiterUserId, dto.contractPdfUrl);

    if (dto.signingMethod === ContractSigningMethod.SMARTCA) {
      await this.assertSmartCaDraft(recruiterUserId, dto.contractPdfUrl || null);
    }
    if (dto.signingMethod === ContractSigningMethod.ELECTRONIC || dto.signingMethod === ContractSigningMethod.SMARTCA) {
      await this.verifyElectronicSigningEntitlement(recruiterUserId);
    }

    const jobTitle = dto.jobTitle || source.jobTitle;
    const salary = dto.salary !== undefined
      ? new Prisma.Decimal(dto.salary)
      : new Prisma.Decimal(offer.salary);
    const salaryPeriod = dto.salaryPeriod || offer.salaryPeriod || 'MONTHLY';
    const currency = dto.currency || offer.currency || 'VND';
    const startDate = dto.startDate ? new Date(dto.startDate) : new Date(offer.startDate);
    const rawWorkType = dto.workType || offer.workType;
    let workType = rawWorkType || 'Toàn thời gian (Tại văn phòng)';
    if (rawWorkType === 'HYBRID') workType = 'Toàn thời gian (Linh hoạt kết hợp)';
    else if (rawWorkType === 'REMOTE') workType = 'Toàn thời gian (Làm việc từ xa)';
    else if (rawWorkType === 'ON_SITE') workType = 'Toàn thời gian (Tại văn phòng)';

    const contractType = dto.contractType || ContractType.FIXED_TERM;
    let endDate: Date | null = null;
    if (contractType !== ContractType.INDEFINITE) {
      if (dto.endDate) {
        endDate = new Date(dto.endDate);
      } else if (contractType === ContractType.PROBATION) {
        // Default probation 60 days
        endDate = new Date(startDate.getTime() + 60 * 24 * 60 * 60 * 1000);
      } else if (contractType === ContractType.INTERNSHIP) {
        // Default internship 3 months
        endDate = new Date(startDate.getTime() + 90 * 24 * 60 * 60 * 1000);
      } else {
        // Default fixed-term 1 year
        endDate = new Date(startDate.getTime() + 365 * 24 * 60 * 60 * 1000);
      }
    }

    const workLocation = dto.workLocation || offer.workLocation || null;
    const benefits = dto.benefits || offer.benefits || null;
    const contractNumber = this.generateContractNumber();

    // Determine legal probation months:
    // - INTERNSHIP: 0 months
    // - PROBATION: 2 months default (max 2 for specialists, max 6 for managers)
    // - FIXED_TERM / INDEFINITE: per DTO or 2 months
    let probationMonths = 0;
    if (contractType === ContractType.PROBATION) {
      probationMonths = dto.probationPeriodMonths ?? 2;
    } else if (contractType === ContractType.INTERNSHIP) {
      probationMonths = 0;
    } else {
      probationMonths = dto.probationPeriodMonths !== undefined ? dto.probationPeriodMonths : 2;
    }

    this.validateContractLegalRules({
      contractType,
      salary: Number(salary),
      startDate,
      endDate,
      probationPeriodMonths: probationMonths,
      probationSalaryRate: dto.probationSalaryRate ?? 85,
    });

    const created = await this.prisma.$transaction(async (tx) => {
      const contract = await tx.contract.create({
        data: {
          contractNumber,
          applicationId,
          offerId: offer.id,
          ...source.adminSummary,
          status: ContractStatus.DRAFT,
          contractType,
          signingMethod: dto.signingMethod || ContractSigningMethod.MANUAL,
          jobTitle,
          salary,
          salaryPeriod,
          currency,
          startDate,
          endDate,
          workType,
          workLocation,
          workingHours: dto.workingHours || 'Thứ 2 - Thứ 6 (8h30 - 17h30)',
          probationPeriodMonths: probationMonths,
          probationSalaryRate: dto.probationSalaryRate ?? 85,
          benefits,
          customTerms: dto.customTerms || null,
          contractPdfUrl: dto.contractPdfUrl || null,
        },
      });

      await tx.contractHistory.create({
        data: {
          contractId: contract.id,
          action: 'CREATED',
          performedByUserId: recruiterUserId,
          note: 'Nhà tuyển dụng đã tạo bản nháp hợp đồng.',
          snapshot: {
            contractNumber,
            jobTitle,
            salary: String(salary),
            startDate,
            offerSource: offer,
            parties: source.parties,
          },
        },
      });

      return contract;
    }).catch((error: unknown) => {
      const target = error instanceof Prisma.PrismaClientKnownRequestError ? error.meta?.target : undefined;
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002'
        && Array.isArray(target) && target.some((field) => field === 'application_id' || field === 'offer_id')) {
        throw new ConflictException('Hồ sơ đã có hợp đồng. Vui lòng tải lại để xem bản hiện tại.');
      }
      throw error;
    });

    return created;
  }

  /**
   * 2. Get contract by application ID
   */
  async getContractByApplication(userId: string, applicationId: string) {
    const contract = await this.prisma.contract.findUnique({
      where: { applicationId },
      include: {
        application: {
          include: {
            job: {
              select: {
                id: true,
                title: true,
                recruiter: {
                  select: {
                    userId: true,
                    user: { select: { fullName: true, email: true } },
                    company: { select: { id: true, name: true, logoUrl: true, address: true } },
                  },
                },
              },
            },
            candidate: {
              select: {
                id: true,
                userId: true,
                fullName: true,
                email: true,
                phone: true,
                address: true,
                user: { select: { fullName: true, email: true } },
              },
            },
          },
        },
        offer: true,
        histories: {
          orderBy: { createdAt: 'desc' },
          take: 20,
        },
      },
    });

    if (!contract) {
      return { contract: null };
    }

    const { isRecruiter, isCandidate, isAdmin, isEmployerSigner } =
      await this.accessService.getContractActorAccess(userId, applicationId);
    if (isCandidate && !isRecruiter && contract.status === ContractStatus.DRAFT) return { contract: null };

    const scan = contract.histories.find(({ action }) => ['SCAN_PENDING_REVIEW', 'SCAN_APPROVED', 'SCAN_REJECTED'].includes(action));
    const scanReview = scan ? { status: scan.action, note: isRecruiter || isAdmin ? scan.note : null } : null;
    const visibleHistories = isAdmin
      ? contract.histories
      : contract.histories.filter(({ action }) => !action.startsWith('SMARTCA_PDF_'));
    const histories = visibleHistories.map((history) => {
      if (!history.action.startsWith('SCAN_')) return history;
      return { ...history, snapshot: null, note: isRecruiter || isAdmin ? history.note : null };
    });
    const allowedActions = this.allowedActions(contract, { isRecruiter, isCandidate, isEmployerSigner });
    return { contract: { ...await this.contractDocument(contract), scanReview, histories, allowedActions }, isRecruiter, isCandidate, isAdmin };
  }

  /** What the viewer may do now. Every endpoint that returns a contract to the UI must include it. */
  private allowedActions(
    contract: {
      status: ContractStatus;
      signingMethod: ContractSigningMethod;
      candidateSignedAt: Date | null;
      employerSignedAt: Date | null;
      histories?: { action: string }[];
    },
    actor: { isRecruiter: boolean; isCandidate: boolean; isEmployerSigner: boolean },
  ) {
    const { isRecruiter, isCandidate, isEmployerSigner } = actor;
    const approved = contract.status === ContractStatus.APPROVED;
    const scanPending = contract.histories?.find(({ action }) =>
      ['SCAN_PENDING_REVIEW', 'SCAN_APPROVED', 'SCAN_REJECTED'].includes(action),
    )?.action === 'SCAN_PENDING_REVIEW';
    return {
      edit: isRecruiter && (contract.status === ContractStatus.DRAFT || contract.status === ContractStatus.REVISION_REQUESTED),
      review: isCandidate && contract.status === ContractStatus.PENDING_REVIEW,
      signOtp: approved && contract.signingMethod === ContractSigningMethod.ELECTRONIC
        && (isCandidate ? !contract.candidateSignedAt : isEmployerSigner && !contract.employerSignedAt),
      submitScan: approved && isRecruiter && contract.signingMethod === ContractSigningMethod.MANUAL
        && !scanPending,
    };
  }

  /**
   * 3. Get contract by contract ID
   */
  async validateDisputeContractLink(actorId: string, applicationId: string, contractId: string) {
    const context = await this.findContractWithAccess(actorId, contractId);
    if (context.contract.applicationId !== applicationId) {
      throw new NotFoundException('Không tìm thấy hợp đồng của hồ sơ ứng tuyển.');
    }
    return context;
  }

  async getDisputeContractEvidence(actorId: string, applicationId: string, contractId: string) {
    const { contract, isAdmin } = await this.validateDisputeContractLink(actorId, applicationId, contractId);
    const document = await this.contractDocument(contract);
    const revision = 'documentRevisionId' in document ? document : null;
    const source = await this.prisma.contractHistory.findFirst({
      where: { contractId, action: 'CREATED' }, select: { snapshot: true },
    });
    const offer = (source?.snapshot as { offerSource?: { salary?: unknown; currency?: unknown; startDate?: unknown } } | null)?.offerSource;
    const sourceOffer = typeof offer?.salary === 'string' && typeof offer.currency === 'string'
      ? { salary: offer.salary, currency: offer.currency, startDate: typeof offer.startDate === 'string' ? offer.startDate : null }
      : null;
    const scan = contract.auditCertificate as { manualScan?: { pages?: unknown[] } } | null;
    return {
      documentSource: revision ? 'REVISION' : 'LEGACY',
      offer: sourceOffer,
      scanPageCount: Array.isArray(scan?.manualScan?.pages) ? scan.manualScan.pages.length : 0,
      contract: {
        id: document.id, applicationId: document.applicationId, status: document.status,
        contractNumber: document.contractNumber, contractType: document.contractType, signingMethod: document.signingMethod,
        jobTitle: document.jobTitle, salary: document.salary.toString(), salaryPeriod: document.salaryPeriod,
        currency: document.currency, startDate: document.startDate, endDate: document.endDate,
        workType: document.workType, workLocation: document.workLocation, workingHours: document.workingHours,
        probationPeriodMonths: document.probationPeriodMonths, probationSalaryRate: document.probationSalaryRate,
        benefits: document.benefits, customTerms: document.customTerms,
        application: {
          id: document.applicationId,
          candidate: document.application.candidate,
          job: {
            id: document.application.job.id,
            title: document.application.job.title,
            recruiter: document.application.job.recruiter,
          },
        },
        publicLookupCode: document.publicLookupCode,
        version: document.version, documentRevisionId: revision?.documentRevisionId,
        documentVersion: 'documentVersion' in document ? document.documentVersion : undefined,
        createdAt: document.createdAt, updatedAt: document.updatedAt,
        candidateSignedAt: document.candidateSignedAt, employerSignedAt: document.employerSignedAt,
        candidateSignatureUrl: document.candidateSignatureUrl, employerSignatureUrl: document.employerSignatureUrl,
        candidateOtpVerifiedAt: document.candidateOtpVerifiedAt, employerOtpVerifiedAt: document.employerOtpVerifiedAt,
        pdfSha256Hash: document.pdfSha256Hash,
        ...(isAdmin ? { candidateSignerIp: document.candidateSignerIp, employerSignerIp: document.employerSignerIp } : {}),
        histories: document.histories.map(({ id, contractId, action, createdAt, note }) => ({
          id, contractId, action, createdAt, ...(isAdmin ? { note } : {}),
        })),
      },
    };
  }

  async getContractById(userId: string, contractId: string) {
    const result = await this.findContractWithAccess(userId, contractId);
    return {
      ...result,
      contract: {
        ...await this.contractDocument(result.contract),
        allowedActions: this.allowedActions(result.contract, result),
      },
    };
  }

  async getMyContracts(userId: string) {
    const profile = await this.prisma.candidateProfile.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!profile) {
      return [];
    }

    const contracts = await this.prisma.contract.findMany({
      where: {
        application: {
          candidateId: profile.id,
        },
      },
      include: {
        application: {
          include: {
            job: {
              select: {
                id: true,
                title: true,
                location: true,
                recruiter: {
                  select: {
                    userId: true,
                    user: { select: { fullName: true, email: true, phone: true } },
                    company: { select: { id: true, name: true, logoUrl: true, address: true } },
                  },
                },
              },
            },
          },
        },
        warrantyClaim: true,
        histories: {
          orderBy: { createdAt: 'desc' },
          take: 20,
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return Promise.all(
      contracts.map(async (c) => {
        const doc = await this.contractDocument(c);
        return {
          ...c,
          ...doc,
          warrantyClaim: c.warrantyClaim,
          // Own contracts only, so the viewer is always the candidate here.
          allowedActions: this.allowedActions(c, {
            isRecruiter: false,
            isCandidate: true,
            isEmployerSigner: false,
          }),
        };
      }),
    );
  }

  async downloadSignedContract(userId: string, contractId: string, res: Response) {
    const { contract } = await this.findContractWithAccess(userId, contractId);
    if (!contract) {
      throw new NotFoundException('Hợp đồng không tồn tại.');
    }
    const safeName = `${(contract.contractNumber || 'contract').replace(/[^a-zA-Z0-9._-]/g, '_')}.pdf`;
    const sendPdf = (buffer: Buffer) => {
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      res.setHeader('Content-Length', buffer.length);
      return res.send(buffer);
    };

    // SmartCA: bản ký nằm ở SmartCaAttempt.outputPath trong bucket riêng; contractPdfUrl
    // chỉ là tham chiếu "smartca:<id>" tới PDF gốc chưa ký, không phải đường dẫn storage.
    if (
      contract.signingMethod === ContractSigningMethod.SMARTCA ||
      contract.contractPdfUrl?.startsWith('smartca:')
    ) {
      const finalAttemptId = (contract.auditCertificate as { finalAttemptId?: string } | null)?.finalAttemptId;
      const attempt = await this.prisma.smartCaAttempt.findFirst({
        where: finalAttemptId
          ? { id: finalAttemptId, contractId }
          : { contractId, status: 'SUCCESS', outputPath: { not: null } },
        orderBy: { completedAt: 'desc' },
      });
      if (!attempt?.outputPath) {
        throw new NotFoundException('Chưa có bản PDF đã ký SmartCA cho hợp đồng này.');
      }
      const buffer = await this.supabaseStorage?.downloadObject('contract-smartca-private', attempt.outputPath);
      if (!buffer) {
        this.logger.error(`SmartCA signed PDF missing in storage: contract=${contractId} path=${attempt.outputPath}`);
        throw new NotFoundException('Không đọc được bản PDF đã ký SmartCA từ kho lưu trữ.');
      }
      return sendPdf(buffer);
    }

    const pdfUrl = contract.signedPdfUrl || contract.contractPdfUrl;
    if (!pdfUrl) {
      // Ký điện tử trên hệ thống không lưu file riêng: dựng bản A4 có niêm phong từ dữ liệu hợp đồng.
      if (contract.status === ContractStatus.SIGNED) {
        return this.downloadContractPdf(userId, contractId, res);
      }
      throw new NotFoundException('Chưa có tệp PDF cho hợp đồng này.');
    }

    if (pdfUrl.startsWith('http://') || pdfUrl.startsWith('https://')) {
      // Trình duyệt gọi bằng fetch kèm Bearer nên redirect chéo origin sẽ bị CORS chặn
      // (không báo lỗi rõ). Với URL Supabase, tải phía server rồi trả thẳng file.
      const supabaseOrigin = process.env.SUPABASE_URL ? new URL(process.env.SUPABASE_URL).origin : null;
      if (supabaseOrigin && new URL(pdfUrl).origin === supabaseOrigin) {
        try {
          const upstream = await fetch(pdfUrl, { signal: AbortSignal.timeout(15_000) });
          if (upstream.ok) return sendPdf(Buffer.from(await upstream.arrayBuffer()));
          this.logger.warn(`Upstream signed PDF returned ${upstream.status} (contract=${contractId})`);
        } catch (error) {
          this.logger.warn(`Upstream signed PDF fetch failed (contract=${contractId}): ${String(error)}`);
        }
      }
      return res.redirect(pdfUrl);
    }

    if (pdfUrl.startsWith('/api/contracts/template-pdf/')) {
      const parts = pdfUrl.split('/');
      const fileName = parts.pop();
      const uploaderId = parts.pop();
      if (uploaderId && fileName) {
        return this.streamTemplatePdf(userId, uploaderId, fileName, res);
      }
    }

    const contractsBucket = process.env.SUPABASE_CONTRACTS_BUCKET || 'contracts';
    if (this.supabaseStorage?.isConfigured()) {
      const buffer = await this.supabaseStorage.downloadObject(contractsBucket, pdfUrl);
      if (buffer) return sendPdf(buffer);
    }

    const localPath = path.join(process.cwd(), 'uploads', pdfUrl);
    if (fs.existsSync(localPath)) {
      return sendPdf(fs.readFileSync(localPath));
    }

    // Không có file lưu trữ nhưng hợp đồng đã ký: dựng lại bản A4 thay vì báo lỗi.
    if (contract.status === ContractStatus.SIGNED) {
      this.logger.warn(`Signed PDF not found in storage (contract=${contractId}, ref=${pdfUrl}); regenerating A4`);
      return this.downloadContractPdf(userId, contractId, res);
    }

    throw new NotFoundException('Không thể tải tệp PDF của hợp đồng.');
  }

  /**
   * 4. Update contract terms (Recruiter only, in DRAFT or REVISION_REQUESTED)
   */
  async updateContract(recruiterUserId: string, contractId: string, dto: UpdateContractDto) {
    const { contract, isRecruiter } = await this.findContractWithAccess(recruiterUserId, contractId);
    if (!isRecruiter) {
      throw new ForbiddenException('Chỉ nhà tuyển dụng mới có quyền cập nhật hợp đồng.');
    }

    if (
      contract.status !== ContractStatus.DRAFT &&
      contract.status !== ContractStatus.REVISION_REQUESTED
    ) {
      throw new BadRequestException(
        `Không thể chỉnh sửa hợp đồng khi đang ở trạng thái ${contract.status}.`,
      );
    }

    if (dto.contractPdfUrl !== undefined) {
      await this.assertTemplatePdfOwnership(recruiterUserId, dto.contractPdfUrl);
    }

    const method = dto.signingMethod ?? contract.signingMethod;
    if (method === ContractSigningMethod.SMARTCA) {
      await this.assertSmartCaDraft(recruiterUserId, dto.contractPdfUrl ?? contract.contractPdfUrl);
    }
    if (dto.signingMethod === ContractSigningMethod.ELECTRONIC || dto.signingMethod === ContractSigningMethod.SMARTCA) {
      await this.verifyElectronicSigningEntitlement(recruiterUserId);
    }

    const data: Prisma.ContractUpdateInput = {};
    if (dto.contractType !== undefined) {
      data.contractType = dto.contractType;
      if (dto.contractType === ContractType.INDEFINITE) {
        data.endDate = null;
      }
      if (dto.contractType === ContractType.INTERNSHIP) {
        data.probationPeriodMonths = 0;
      }
    }
    if (dto.signingMethod !== undefined) data.signingMethod = dto.signingMethod;
    if (dto.jobTitle !== undefined) data.jobTitle = dto.jobTitle;
    if (dto.salary !== undefined) data.salary = new Prisma.Decimal(dto.salary);
    if (dto.salaryPeriod !== undefined) data.salaryPeriod = dto.salaryPeriod;
    if (dto.currency !== undefined) data.currency = dto.currency;
    if (dto.startDate !== undefined) data.startDate = new Date(dto.startDate);
    if (dto.endDate !== undefined) {
      const activeContractType = dto.contractType ?? contract.contractType;
      data.endDate = activeContractType === ContractType.INDEFINITE ? null : (dto.endDate ? new Date(dto.endDate) : null);
    }
    if (dto.workType !== undefined) data.workType = dto.workType;
    if (dto.workLocation !== undefined) data.workLocation = dto.workLocation;
    if (dto.workingHours !== undefined) data.workingHours = dto.workingHours;
    if (dto.probationPeriodMonths !== undefined) data.probationPeriodMonths = dto.probationPeriodMonths;
    if (dto.probationSalaryRate !== undefined) data.probationSalaryRate = dto.probationSalaryRate;
    if (dto.benefits !== undefined) data.benefits = dto.benefits;
    if (dto.customTerms !== undefined) data.customTerms = dto.customTerms;
    if (dto.contractPdfUrl !== undefined) data.contractPdfUrl = dto.contractPdfUrl || null;

    data.version = { increment: 1 };
    if (contract.status === ContractStatus.REVISION_REQUESTED) {
      data.status = ContractStatus.DRAFT;
      if (contract.candidateSignedAt || contract.employerSignedAt || contract.candidateSignatureUrl || contract.employerSignatureUrl) {
        Object.assign(data, {
          candidateSignedAt: null, candidateSignatureUrl: null, candidateOtpVerifiedAt: null,
          candidateSignerIp: null, candidateSignerUserAgent: null,
          employerSignedAt: null, employerSignatureUrl: null, employerOtpVerifiedAt: null,
          employerSignerIp: null, employerSignerUserAgent: null,
          pdfSha256Hash: null, auditCertificate: Prisma.DbNull,
        });
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM contracts WHERE id = ${contractId} FOR UPDATE`;
      const fresh = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
      if (fresh.status !== contract.status || fresh.version !== contract.version
        || fresh.version !== dto.expectedVersion
        || fresh.updatedAt.getTime() !== contract.updatedAt.getTime()) {
        throw new ConflictException('Hợp đồng đã thay đổi. Vui lòng tải lại.');
      }
      const res = await tx.contract.update({
        where: { id: contractId },
        data,
      });

      await tx.contractHistory.create({
        data: {
          contractId,
          action: 'UPDATED',
          performedByUserId: recruiterUserId,
          note: `Đã cập nhật các điều khoản (Phiên bản v${res.version}).`,
        },
      });

      return res;
    });

    return updated;
  }

  /**
   * 5. Send contract to candidate for review
   */
  async sendContract(recruiterUserId: string, contractId: string, expectedVersion: number) {
    const { contract, isRecruiter } = await this.findContractWithAccess(recruiterUserId, contractId);
    if (!isRecruiter) {
      throw new ForbiddenException('Chỉ nhà tuyển dụng mới có quyền gửi hợp đồng.');
    }

    if (contract.status !== ContractStatus.DRAFT) {
      throw new BadRequestException(
        `Chỉ có thể gửi hợp đồng đang ở trạng thái Nháp (hiện tại: ${contract.status}).`,
      );
    }

    const smartCaPdf = contract.signingMethod === ContractSigningMethod.SMARTCA
      ? await this.assertSmartCaDraft(recruiterUserId, contract.contractPdfUrl)
      : null;

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM contracts WHERE id = ${contractId} FOR UPDATE`;
      const fresh = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
      if (fresh.status !== contract.status || fresh.version !== contract.version
        || fresh.version !== expectedVersion
        || fresh.updatedAt.getTime() !== contract.updatedAt.getTime() || (smartCaPdf && this.smartCaTermsKey(fresh) !== this.smartCaTermsKey(contract))) {
        throw new ConflictException('Hợp đồng đã thay đổi. Vui lòng tải lại.');
      }
      const revision = await tx.contractRevision.create({
        data: {
          contractId,
          version: fresh.version,
          document: {
            ...this.documentTerms(fresh),
            application: {
              id: contract.applicationId,
              candidate: contract.application.candidate,
              job: {
                id: contract.application.job.id,
                title: contract.application.job.title,
                recruiter: contract.application.job.recruiter,
              },
            },
          },
          termsHash: this.signingTermsKey(fresh),
          sourcePdfHash: smartCaPdf?.sha256,
        },
      });
      const res = await tx.contract.update({
        where: { id: contractId },
        data: {
          status: ContractStatus.PENDING_REVIEW,
          adminCandidateName: contract.application.candidate.fullName,
          adminCandidateEmail: contract.application.candidate.email,
          adminCompanyName: contract.application.job.recruiter?.company?.name ?? null,
        },
      });

      await tx.contractHistory.create({
        data: {
          contractId,
          action: 'SENT_FOR_REVIEW',
          snapshot: {
            revisionId: revision.id,
            version: revision.version,
            ...(smartCaPdf ? { pdfId: smartCaPdf.id, sha256: smartCaPdf.sha256, termsKey: this.smartCaTermsKey(contract) } : {}),
          },
          performedByUserId: recruiterUserId,
          note: 'Nhà tuyển dụng đã gửi hợp đồng để ứng viên xem xét.',
        },
      });

      // Surface the contract step in the application timeline (stage stays OFFERED).
      await tx.applicationStatusHistory.create({
        data: {
          applicationId: contract.applicationId,
          previousStage: contract.application.currentStage,
          newStage: contract.application.currentStage,
          changedByUserId: recruiterUserId,
          note: `Nhà tuyển dụng đã gửi Hợp đồng lao động ${contract.contractNumber} cho ứng viên xem xét.`,
        },
      });

      return res;
    });

    // Notify candidate
    if (contract.application.candidate.userId) {
      try {
        await this.notificationsService.createNotification({
          recipientUserId: contract.application.candidate.userId,
          applicationId: contract.application.id,
          title: `Hợp đồng lao động: ${contract.application.job.title}`,
          message: `Nhà tuyển dụng đã gửi bản dự thảo Hợp đồng lao động (${contract.contractNumber}). Vui lòng xem xét các điều khoản.`,
          payload: { contractId: contract.id },
        });
      } catch (err) {
        this.logger.warn(`Failed to notify candidate about contract: ${err}`);
      }
    }

    return updated;
  }

  /**
   * 6. Candidate requests revision
   */
  async requestRevision(candidateUserId: string, contractId: string, dto: CandidateFeedbackDto) {
    const { contract, isCandidate } = await this.findContractWithAccess(candidateUserId, contractId);
    if (!isCandidate) {
      throw new ForbiddenException('Chỉ ứng viên nhận hợp đồng mới có quyền yêu cầu chỉnh sửa.');
    }

    if (contract.status !== ContractStatus.PENDING_REVIEW) {
      throw new ConflictException(
        `Không thể yêu cầu sửa đổi khi hợp đồng ở trạng thái ${contract.status}.`,
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM contracts WHERE id = ${contractId} FOR UPDATE`;
      const fresh = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
      if (fresh.status !== contract.status || fresh.version !== contract.version
        || fresh.version !== dto.expectedVersion
        || fresh.updatedAt.getTime() !== contract.updatedAt.getTime()) {
        throw new ConflictException('Hợp đồng đã thay đổi. Vui lòng tải lại.');
      }
      const revision = await this.latestRevision(contractId, tx);
      if (revision && (revision.version !== fresh.version || revision.termsHash !== this.signingTermsKey(fresh))) {
        throw new ConflictException('Bản hợp đồng đã gửi đã thay đổi. Vui lòng tải lại.');
      }
      const res = await tx.contract.update({
        where: { id: contractId },
        data: {
          status: ContractStatus.REVISION_REQUESTED,
          latestRevisionNote: dto.note,
        },
      });

      await tx.contractHistory.create({
        data: {
          contractId,
          action: 'REVISION_REQUESTED',
          ...(revision ? { snapshot: { revisionId: revision.id, version: revision.version } } : {}),
          performedByUserId: candidateUserId,
          note: dto.note,
        },
      });

      return res;
    });

    // Notify recruiter
    const recruiterUserId = contract.application.job.recruiter?.userId;
    if (recruiterUserId) {
      try {
        await this.notificationsService.createNotification({
          recipientUserId: recruiterUserId,
          applicationId: contract.application.id,
          title: `Ứng viên yêu cầu điều chỉnh hợp đồng (${contract.contractNumber})`,
          message: `Ứng viên ${contract.application.candidate.fullName} đã gửi ý kiến góp ý điều khoản: "${dto.note.slice(0, 80)}..."`,
          payload: { contractId: contract.id },
        });
      } catch (err) {
        this.logger.warn(`Failed to notify recruiter about revision: ${err}`);
      }
    }

    return updated;
  }

  /**
   * 7. Candidate approves contract terms
   */
  async approveContract(candidateUserId: string, contractId: string, expectedVersion: number) {
    const { contract, isCandidate } = await this.findContractWithAccess(candidateUserId, contractId);
    if (!isCandidate) {
      throw new ForbiddenException('Chỉ ứng viên nhận hợp đồng mới có quyền phê duyệt.');
    }

    if (contract.status !== ContractStatus.PENDING_REVIEW) {
      throw new ConflictException(
        `Không thể phê duyệt khi hợp đồng ở trạng thái ${contract.status}.`,
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM contracts WHERE id = ${contractId} FOR UPDATE`;
      const fresh = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
      if (fresh.status !== contract.status || fresh.version !== contract.version
        || fresh.version !== expectedVersion
        || fresh.updatedAt.getTime() !== contract.updatedAt.getTime()) {
        throw new ConflictException('Hợp đồng đã thay đổi. Vui lòng tải lại.');
      }
      const revision = await this.latestRevision(contractId, tx);
      if (revision && (revision.version !== fresh.version || revision.termsHash !== this.signingTermsKey(fresh))) {
        throw new ConflictException('Bản hợp đồng đã gửi đã thay đổi. Vui lòng tải lại.');
      }
      if (revision) await tx.contractRevision.update({ where: { id: revision.id }, data: { approvedAt: new Date() } });
      const res = await tx.contract.update({
        where: { id: contractId },
        data: {
          status: ContractStatus.APPROVED,
        },
      });

      await tx.contractHistory.create({
        data: {
          contractId,
          action: 'APPROVED',
          ...(revision ? { snapshot: { revisionId: revision.id, version: revision.version } } : {}),
          performedByUserId: candidateUserId,
          note: 'Ứng viên đã thống nhất và phê duyệt toàn bộ điều khoản hợp đồng.',
        },
      });

      return res;
    });

    // Notify recruiter
    const recruiterUserId = contract.application.job.recruiter?.userId;
    if (recruiterUserId) {
      try {
        await this.notificationsService.createNotification({
          recipientUserId: recruiterUserId,
          applicationId: contract.application.id,
          title: `Hợp đồng đã được ứng viên duyệt (${contract.contractNumber})`,
          message: `Ứng viên ${contract.application.candidate.fullName} đã đồng ý toàn bộ điều khoản. Hai bên có thể tiến hành ký.`,
          payload: { contractId: contract.id },
        });
      } catch (err) {
        this.logger.warn(`Failed to notify recruiter about contract approval: ${err}`);
      }
    }

    return updated;
  }

  /**
   * 8. Manual signing: Recruiter uploads signed scan PDF with SHA-256 seal & Audit Trail
   */
  private async queueSignedScan(
    contract: Awaited<ReturnType<ContractsService['findContractWithAccess']>>['contract'],
    uploaderId: string,
    certificate: Prisma.InputJsonValue,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM contracts WHERE id = ${contract.id} FOR UPDATE`;
      const current = await tx.contract.findUniqueOrThrow({ where: { id: contract.id } });
      if (current.signingMethod !== ContractSigningMethod.MANUAL || current.status !== ContractStatus.APPROVED || current.version !== contract.version
        || current.updatedAt.getTime() !== contract.updatedAt.getTime()) {
        throw new ConflictException('Cần dùng phiên bản hợp đồng đã được hai bên thống nhất.');
      }
      const evidence = this.verificationRequired
        ? await this.verification!.signingEvidence(tx, contract.application, undefined, true)
        : undefined;
      const revision = await this.approvedRevision(current, tx);
      const existing = await tx.contractHistory.findFirst({ where: { contractId: contract.id, action: 'SCAN_PENDING_REVIEW' } });
      if (existing) throw new ConflictException('Hợp đồng đã có bản scan đang chờ duyệt.');
      const history = await tx.contractHistory.create({
        data: {
          contractId: contract.id,
          performedByUserId: uploaderId,
          action: 'SCAN_PENDING_REVIEW',
          snapshot: { certificate, revisionId: revision?.id ?? null, ...(evidence ? { evidence } : {}), version: current.version, updatedAt: current.updatedAt.toISOString() },
        },
      });
      return { pendingReview: true, reviewId: history.id };
    });
  }

  async listPendingScans() {
    const rows = await this.prisma.contractHistory.findMany({
      where: { action: 'SCAN_PENDING_REVIEW' },
      orderBy: { createdAt: 'asc' },
      take: 100,
      include: { contract: { select: { contractNumber: true } } },
    });
    return rows.map(({ id, contractId, performedByUserId, snapshot, contract }) => {
      const pending = snapshot as unknown as PendingScan;
      return {
        id, contractId, performedByUserId, contractNumber: contract.contractNumber,
        version: pending.version,
        candidateName: pending.evidence?.candidateName ?? pending.certificate.candidate?.name ?? 'Ứng viên',
        signerName: pending.evidence?.signerName ?? pending.certificate.employer?.recruiterName ?? 'Đại diện tuyển dụng',
        companyName: pending.evidence?.companyName ?? pending.certificate.employer?.company ?? 'Doanh nghiệp tuyển dụng',
        pageCount: pending.certificate.manualScan.pages?.length ?? 0,
      };
    });
  }

  async reviewSignedScan(adminId: string, reviewId: string, approved: boolean, reason?: unknown) {
    const note = typeof reason === 'string' ? reason.trim() : '';
    if (note.length > 500 || (!approved && !note)) {
      throw new BadRequestException('Vui lòng ghi lý do từ chối, tối đa 500 ký tự.');
    }
    const outcome = await this.prisma.$transaction(async (tx) => {
      const review = await tx.contractHistory.findUnique({ where: { id: reviewId } });
      if (!review || review.action !== 'SCAN_PENDING_REVIEW') throw new NotFoundException('Không tìm thấy bản scan chờ duyệt.');
      if (review.performedByUserId === adminId) throw new ForbiddenException('Không thể tự duyệt bản scan của mình.');
      if (approved) await this.lockApplicationForSigning(tx, review.contractId);
      await tx.$queryRaw`SELECT id FROM contracts WHERE id = ${review.contractId} FOR UPDATE`;
      const decision = await tx.contractHistory.updateMany({
        where: { id: reviewId, action: 'SCAN_PENDING_REVIEW' },
        data: { action: approved ? 'SCAN_APPROVED' : 'SCAN_REJECTED', note: note || null },
      });
      if (decision.count !== 1) throw new ConflictException('Bản scan đã được xử lý.');

      let candidateUserId: string | null = null;
      let applicationId: string | undefined;
      if (approved) {
        const pending = review.snapshot as unknown as PendingScan;
        const contract = await tx.contract.findUniqueOrThrow({
          where: { id: review.contractId },
          include: { application: { include: { candidate: true, job: { include: { recruiter: { include: { company: true } } } } } } },
        });
        if (contract.status !== ContractStatus.APPROVED || contract.version !== pending.version
          || contract.updatedAt.toISOString() !== pending.updatedAt) {
          throw new ConflictException('Hợp đồng đã thay đổi. Vui lòng từ chối để yêu cầu nộp lại.');
        }
        if (contract.signingMethod !== ContractSigningMethod.MANUAL) {
          throw new ConflictException('Chỉ có thể duyệt bản scan của hợp đồng ký tay.');
        }
        const evidence = this.verificationRequired || pending.evidence
          ? await this.verification!.signingEvidence(tx, contract.application, undefined, true)
          : undefined;
        if (pending.evidence && evidence && Object.keys(evidence).some((key) => {
          const field = key as keyof typeof evidence;
          return pending.evidence?.[field] !== evidence[field];
        })) {
          throw new ConflictException('Hồ sơ xác minh đã thay đổi. Vui lòng từ chối để yêu cầu nộp lại.');
        }
        const revision = await this.approvedRevision(contract, tx);
        if ((revision?.id ?? null) !== (pending.revisionId ?? null)) {
          throw new ConflictException('Bản scan không thuộc phiên bản hợp đồng đã thống nhất.');
        }
        const { certificate } = pending;
        const now = new Date();
        await tx.contract.update({
          where: { id: contract.id },
          data: {
            status: ContractStatus.SIGNED, signingMethod: 'MANUAL', version: { increment: 1 },
            signedPdfUrl: certificate.manualScan.signedPdfUrl, pdfSha256Hash: certificate.sha256Hash,
            candidateSignedAt: now, employerSignedAt: now,
            candidateSignatureUrl: null, employerSignatureUrl: null,
            candidateOtpVerifiedAt: null, employerOtpVerifiedAt: null,
            candidateSignerIp: null, employerSignerIp: null,
            candidateSignerUserAgent: null, employerSignerUserAgent: null,
            auditCertificate: {
              ...certificate, revisionId: revision?.id ?? null, ...(evidence ? { verification: evidence } : {}), approvedById: adminId, approvedAt: now.toISOString(),
              uploadedById: review.performedByUserId,
            } as Prisma.InputJsonValue,
          },
        });
        await this.recordContractSigned(tx, contract.id, contract.applicationId, review.performedByUserId ?? adminId);
        candidateUserId = contract.application.candidate.userId;
        applicationId = contract.applicationId;
      }

      await tx.contractHistory.create({
        data: {
          contractId: review.contractId, performedByUserId: adminId,
          action: approved ? 'SIGNED_MANUAL_SCAN' : 'SIGNED_SCAN_REJECTED',
          note: note || null, snapshot: { reviewId },
        },
      });
      return { contractId: review.contractId, uploaderId: review.performedByUserId, candidateUserId, applicationId };
    });
    const recipientId = approved ? outcome.candidateUserId : outcome.uploaderId;
    if (recipientId) {
      try {
        await this.notificationsService.createNotification({
          recipientUserId: recipientId, applicationId: outcome.applicationId,
          title: approved ? 'Bản scan hợp đồng đã được duyệt' : 'Bản scan hợp đồng cần nộp lại',
          message: approved ? 'Hợp đồng đã được ghi nhận ký hoàn tất.' : note,
          payload: { contractId: outcome.contractId },
        });
      } catch (error) {
        this.logger.warn('Không thể gửi thông báo kết quả duyệt bản scan.', error);
      }
    }
    return { approved };
  }

  private isValidSignedScanMagicBytes(buffer: Buffer, mimeType: string): boolean {
    if (!buffer || buffer.length < 4) return false;
    if (mimeType === 'application/pdf') {
      return buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-';
    }
    if (mimeType === 'image/jpeg') {
      return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    }
    if (mimeType === 'image/png') {
      return (
        buffer.length >= 8 &&
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47 &&
        buffer[4] === 0x0d &&
        buffer[5] === 0x0a &&
        buffer[6] === 0x1a &&
        buffer[7] === 0x0a
      );
    }
    if (mimeType === 'image/webp') {
      return (
        buffer.length >= 12 &&
        buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buffer.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    }
    return false;
  }

  async uploadSignedContractFiles(
    recruiterUserId: string,
    contractId: string,
    files: Express.Multer.File[],
    note?: string,
    clientMeta?: { ip: string; userAgent: string },
  ) {
    if (!files || files.length === 0) {
      throw new BadRequestException('Vui lòng chọn ít nhất một file ảnh hoặc PDF bản scan hợp đồng.');
    }

    const { contract, isRecruiter } = await this.findContractWithAccess(recruiterUserId, contractId);
    if (!isRecruiter) {
      throw new ForbiddenException('Chỉ nhà tuyển dụng mới có quyền upload bản scan hợp đồng đã ký.');
    }
    if (contract.signingMethod !== ContractSigningMethod.MANUAL || contract.status !== ContractStatus.APPROVED) {
      throw new ConflictException('Chỉ có thể nộp bản scan cho hợp đồng ký tay đã thống nhất điều khoản.');
    }
    if (this.verificationRequired) {
      await this.verification!.signingEvidence(this.prisma, contract.application);
    }
    const pending = await this.prisma.contractHistory.findFirst({
      where: { contractId, action: 'SCAN_PENDING_REVIEW' },
    });
    if (pending) throw new ConflictException('Hợp đồng đã có bản scan đang chờ duyệt.');

    const now = new Date();
    const uploaderIp = clientMeta?.ip || '127.0.0.1';
    const uploaderUserAgent = clientMeta?.userAgent || 'Web Browser';

    const allowedScanMimes = [
      'image/jpeg',
      'image/png',
      'image/webp',
      'application/pdf',
    ];
    for (const file of files) {
      if (!file || !file.buffer || file.buffer.length === 0) {
        throw new BadRequestException('File bản scan không được rỗng.');
      }
      if (!allowedScanMimes.includes(file.mimetype)) {
        throw new BadRequestException(
          `Định dạng file '${file.mimetype}' không hợp lệ. Chỉ hỗ trợ PDF, JPG, PNG hoặc WEBP.`,
        );
      }
      const ext = path.extname(file.originalname || '').toLowerCase();
      const expectedExts: Record<string, string[]> = {
        'image/jpeg': ['.jpg', '.jpeg'],
        'image/png': ['.png'],
        'image/webp': ['.webp'],
        'application/pdf': ['.pdf'],
      };
      const validExts = expectedExts[file.mimetype];
      if (!validExts || !validExts.includes(ext)) {
        throw new BadRequestException(`Phần mở rộng '${ext}' không khớp với loại tệp '${file.mimetype}'.`);
      }
      if (!this.isValidSignedScanMagicBytes(file.buffer, file.mimetype)) {
        throw new BadRequestException(`Nội dung tệp '${file.originalname}' không đúng định dạng.`);
      }
    }

    const storage = this.supabaseStorage;
    if (!storage?.isConfigured()) {
      throw new ServiceUnavailableException('Dịch vụ lưu trữ bản scan hợp đồng chưa được cấu hình.');
    }

    const contractScanBucket = process.env.SUPABASE_CONTRACTS_BUCKET || 'contracts';
    const apiBase = process.env.RECRUITMENT_PUBLIC_API_URL || 'http://localhost:3001/api';
    const uploadStamp = crypto.randomUUID();
    const uploads = await Promise.allSettled(files.map(async (file, index) => {
      const pageNumber = index + 1;
      const uploaded = await storage.uploadObject({
        bucket: contractScanBucket,
        objectPath: `contracts/${contractId}/page-${pageNumber}-${uploadStamp}`,
        buffer: file.buffer,
        mimeType: file.mimetype,
        maxFileSizeMb: 15,
        allowedMimeTypes: allowedScanMimes,
        upsert: false,
        requirePrivateBucket: true,
      });
      return {
        pageNumber,
        fileName: file.originalname,
        mimeType: file.mimetype,
        fileSizeBytes: file.size,
        sha256Hash: crypto.createHash('sha256').update(file.buffer).digest('hex'),
        storageBucket: uploaded.bucket,
        objectPath: uploaded.objectPath,
        url: `${apiBase}/contracts/${contractId}/scan-page/${pageNumber}`,
      };
    }));
    const pages = uploads.flatMap((upload) => upload.status === 'fulfilled' ? [upload.value] : []);
    const removeUploadedPages = () => Promise.allSettled(pages.map((page) =>
      storage.removeResume(page.objectPath, page.storageBucket),
    ));
    const failedUpload = uploads.find((upload) => upload.status === 'rejected');
    if (failedUpload) {
      await removeUploadedPages();
      throw failedUpload.reason;
    }

    // Compute cryptographic SHA-256 seal across all uploaded scan files in order
    const combinedBuffer = Buffer.concat(files.map((f) => f.buffer));
    const multiFileSha256 = crypto.createHash('sha256').update(combinedBuffer).digest('hex');

    const primaryScanUrl = pages[0]?.url || `${apiBase}/contracts/${contractId}/scan-page/1`;

    const auditCertificate = {
      contractNumber: contract.contractNumber,
      jobTitle: contract.jobTitle,
      signingMethod: 'MANUAL',
      sha256Hash: multiFileSha256,
      sealedAt: now.toISOString(),
      status: 'FULLY_SIGNED_MANUAL',
      manualScan: {
        totalPages: pages.length,
        signedPdfUrl: primaryScanUrl,
        pages,
        uploadedByRecruiterName: contract.application.job.recruiter?.user?.fullName || 'Đại diện tuyển dụng',
        uploadedByEmail: contract.application.job.recruiter?.user?.email,
        uploadedAt: now.toISOString(),
        uploaderIp,
        userAgent: uploaderUserAgent,
        internalNote: note?.trim() || null,
      },
      candidate: {
        name: contract.application.candidate.fullName,
        email: contract.application.candidate.user?.email || contract.application.candidate.email,
        phone: contract.application.candidate.phone,
        verificationMethod: 'MANUAL_PHYSICAL_SIGNATURE_ON_PAPER',
      },
      employer: {
        company: contract.application.job.recruiter?.company?.name || 'Doanh nghiệp tuyển dụng',
        recruiterName: contract.application.job.recruiter?.user?.fullName || 'Đại diện tuyển dụng',
        verificationMethod: 'MANUAL_PHYSICAL_STAMP_AND_SIGNATURE',
      },
      legalBasis: [
        'Điều 14 Bộ luật Lao động số 45/2019/QH14 (Hợp đồng lao động bằng văn bản giấy ký tay & đóng dấu)',
        'Khoản 1 Điều 9 Luật Giao dịch điện tử số 20/2023/QH15 (Chuyển đổi văn bản giấy sang thông điệp dữ liệu điện tử có lưu vết)',
      ],
    };

    try {
      return await this.queueSignedScan(contract, recruiterUserId, auditCertificate as Prisma.InputJsonValue);
    } catch (error) {
      await removeUploadedPages();
      throw error;
    }
  }

  /**
   * Stream a specific page image/file of a scanned contract (Authorized users only)
   */
  async streamScanPage(userId: string, contractId: string, pageNumber: number, res: Response, reviewId?: string) {
    const { contract, isRecruiter, isCandidate, isAdmin } = await this.findContractWithAccess(userId, contractId);

    if (!contract || (!isRecruiter && !isCandidate && !isAdmin)) {
      throw new ForbiddenException('Bạn không có quyền truy cập trang scan của hợp đồng này.');
    }

    let audit = contract.auditCertificate as any;
    if (reviewId) {
      if (!isAdmin) throw new ForbiddenException('Chỉ admin được xem hồ sơ chờ duyệt.');
      const review = await this.prisma.contractHistory.findFirst({
        where: { id: reviewId, contractId, action: 'SCAN_PENDING_REVIEW' },
      });
      if (!review) throw new NotFoundException('Không tìm thấy bản scan chờ duyệt.');
      audit = (review.snapshot as unknown as PendingScan).certificate;
    }
    const pages = audit?.manualScan?.pages as Array<any> | undefined;
    const page = pages?.find((p: any) => p.pageNumber === pageNumber);

    if (!page) {
      throw new NotFoundException(`Trang ${pageNumber} không tồn tại trong bản scan hợp đồng`);
    }

    const sendVerifiedBuffer = (buffer: Buffer, contentType: string) => {
      if (page.sha256Hash) {
        const actualHash = crypto.createHash('sha256').update(buffer).digest('hex');
        if (actualHash !== page.sha256Hash) {
          this.logger.error(
            `Checksum mismatch on contract ${contractId} page ${pageNumber}: expected ${page.sha256Hash}, got ${actualHash}`,
          );
          throw new ServiceUnavailableException(
            'Dữ liệu bản scan hợp đồng không khớp chữ ký kiểm tra toàn vẹn (SHA-256).',
          );
        }
      }
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Length', buffer.length);
      return res.send(buffer);
    };

    // 1. Primary: Shared object storage
    if (page.objectPath && this.supabaseStorage?.isConfigured()) {
      const bucket = page.storageBucket || process.env.SUPABASE_CONTRACTS_BUCKET || 'contracts';
      const remoteBuffer = await this.supabaseStorage.downloadObject(bucket, page.objectPath);
      if (remoteBuffer) {
        return sendVerifiedBuffer(remoteBuffer, page.mimeType || 'application/octet-stream');
      }
    }

    // 2. Legacy/local dev disk fallback
    const targetDir = path.join(process.cwd(), 'uploads', 'contracts', contractId);
    if (fs.existsSync(targetDir)) {
      const files = fs.readdirSync(targetDir);
      const match = files.find((f) => f.startsWith(`page-${pageNumber}.`) || f.startsWith(`page-${pageNumber}-`));
      if (match) {
        const fullPath = path.join(targetDir, match);
        const diskBuffer = fs.readFileSync(fullPath);
        return sendVerifiedBuffer(diskBuffer, page.mimeType || 'image/jpeg');
      }
    }

    // 3. Legacy inline dataUrl fallback
    if (page.dataUrl) {
      const matches = page.dataUrl.match(/^data:([A-Za-z0-9\-+\/.]+);base64,(.+)$/);
      if (matches) {
        const contentType = matches[1];
        const buffer = Buffer.from(matches[2], 'base64');
        return sendVerifiedBuffer(buffer, contentType);
      }
    }

    throw new NotFoundException('Không tìm thấy dữ liệu ảnh trang scan');
  }

  /**
   * 9. Request 6-digit OTP code before signing (P1.1 2FA DocuSign Standard)
   */
  async signingReadiness(userId: string, contractId: string) {
    const { contract, isCandidate, isEmployerSigner } = await this.findContractWithAccess(userId, contractId);
    if (!isCandidate && !isEmployerSigner) throw new ForbiddenException();
    const verificationUrl = isCandidate ? '/candidate/verification' : '/recruiter/verification';
    if (contract.signingMethod !== ContractSigningMethod.ELECTRONIC || contract.status !== ContractStatus.APPROVED) {
      return { ready: false, message: 'Hợp đồng phải dùng OTP và đã được thống nhất điều khoản.', verificationUrl };
    }
    if (!this.verificationRequired) return { ready: true, verificationUrl };
    try {
      const evidence = await this.verification!.signingEvidence(this.prisma, contract.application, isCandidate ? undefined : userId);
      return {
        ready: true, verificationUrl,
        parties: { candidateName: evidence.candidateName, companyName: evidence.companyName, signerName: evidence.signerName },
      };
    } catch (error) {
      if (!(error instanceof ConflictException) && !(error instanceof ForbiddenException)) throw error;
      return { ready: false, message: error.message, verificationUrl };
    }
  }

  async requestContractOtp(
    userId: string,
    contractId: string,
    emailOverride?: string,
  ) {
    const { contract, isCandidate, isEmployerSigner } = await this.findContractWithAccess(userId, contractId);
    if (contract.signingMethod !== ContractSigningMethod.ELECTRONIC) {
      throw new ConflictException('Hợp đồng này không dùng phương thức ký OTP.');
    }
    if (!isCandidate && !isEmployerSigner) {
      throw new ForbiddenException('Bạn không có quyền thực hiện xác thực trên hợp đồng này.');
    }

    if (contract.status !== ContractStatus.APPROVED) {
      throw new ConflictException('Hợp đồng cần được thống nhất điều khoản trước khi gửi OTP.');
    }

    const verification = this.verificationRequired
      ? await this.verification!.signingEvidence(this.prisma, contract.application, isCandidate ? undefined : userId)
      : undefined;
    const recipientEmail = (isCandidate
      ? contract.application.candidate.user?.email
      : contract.application.job.recruiter?.user?.email)?.trim();
    if (!recipientEmail) {
      throw new BadRequestException('Không tìm thấy địa chỉ email hợp lệ để nhận mã xác thực OTP.');
    }
    if (emailOverride?.trim() && emailOverride.trim().toLowerCase() !== recipientEmail.toLowerCase()) {
      throw new BadRequestException('Mã xác thực chỉ được gửi đến email của người ký hợp đồng.');
    }
    if (!this.emailService.isConfigured()) {
      throw new ServiceUnavailableException('Dịch vụ gửi email xác thực chưa được cấu hình.');
    }

    const otpCode = crypto.randomInt(100000, 1_000_000).toString();
    const otp = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM contracts WHERE id = ${contractId} FOR UPDATE`;
      const access = await this.accessService.getContractActorAccess(userId, contract.applicationId, tx);
      if (isCandidate ? !access.isCandidate : !access.isEmployerSigner) {
        throw new ForbiddenException('Quyền ký hợp đồng đã thay đổi.');
      }
      const fresh = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
      if (fresh.status !== ContractStatus.APPROVED || this.signingTermsKey(fresh) !== this.signingTermsKey(contract)) {
        throw new ConflictException('Hợp đồng đã thay đổi. Vui lòng tải lại.');
      }
      const revision = await this.approvedRevision(fresh, tx);
      const now = Date.now();
      const recentOtp = await tx.contractSigningOtp.findFirst({
        where: { contractId, userId, createdAt: { gte: new Date(now - 60_000) } },
      });
      if (recentOtp) {
        throw new HttpException('Vui lòng đợi 60 giây trước khi yêu cầu mã mới.', HttpStatus.TOO_MANY_REQUESTS);
      }
      await tx.contractSigningOtp.updateMany({
        where: { contractId, userId, isUsed: false },
        data: { isUsed: true },
      });
      const hashedOtp = crypto.createHash('sha256').update(otpCode).digest('hex');
      return tx.contractSigningOtp.create({
        data: { contractId, userId, email: recipientEmail, otpCode: hashedOtp, expiresAt: new Date(now + 300_000), verificationKey: JSON.stringify([this.signingTermsKey(fresh), verification, ...(revision ? [revision.id] : [])]) },
      });
    });

    const jobTitle = contract.jobTitle || contract.application?.job?.title || 'Vị trí công việc';

    // Mask email for privacy (e.g., c***e@example.com)
    const emailParts = recipientEmail.split('@');
    const maskedEmail = emailParts[0].length > 2
      ? `${emailParts[0][0]}***${emailParts[0].slice(-1)}@${emailParts[1]}`
      : `***@${emailParts[1]}`;

    // P2 Issue 2: Send out-of-band OTP code securely via Email (DocuSign 2FA standard)
    const delivered = await this.emailService.sendContractSigningOtp(recipientEmail, contract.contractNumber, otpCode, jobTitle);
    if (!delivered) {
      await this.prisma.contractSigningOtp.update({ where: { id: otp.id }, data: { isUsed: true } });
      throw new ServiceUnavailableException('Không thể gửi email xác thực. Vui lòng thử lại sau.');
    }

    // Notify user via in-app notification system (OUT-OF-BAND: never leak plaintext OTP in in-app alerts)
    try {
      await this.notificationsService.createNotification({
        recipientUserId: userId,
        applicationId: contract.application.id,
        title: `Mã xác thực OTP ký Hợp đồng (${contract.contractNumber})`,
        message: `Mã OTP xác thực ký số gồm 6 chữ số đã được gửi đến email ${maskedEmail}. Vui lòng kiểm tra hộp thư để lấy mã hoàn tất ký hợp đồng.`,
        payload: { contractId: contract.id },
      });
    } catch (err) {
      this.logger.warn(`Failed to dispatch in-app OTP notification: ${err}`);
    }

    this.logger.log(`[P2.2 Contract 2FA OTP] Generated and dispatched out-of-band OTP for contract ${contract.contractNumber} to ${maskedEmail}`);

    return {
      success: true,
      message: `Mã OTP xác thực gồm 6 chữ số đã được gửi đến email ${maskedEmail}.`,
      expiresAt: otp.expiresAt,
      destinationEmail: maskedEmail,
      maskedEmail,
    };
  }

  /**
   * 10. Electronic Signing with OTP Verification & Cryptographic SHA-256 Seal (DocuSign Model)
   */
  async eSignContract(
    userId: string,
    contractId: string,
    dto: ESignContractDto,
    clientMeta: { ip: string; userAgent: string },
  ) {
    const { contract, isEmployerSigner, isCandidate } = await this.findContractWithAccess(userId, contractId);
    if (contract.signingMethod !== ContractSigningMethod.ELECTRONIC) {
      throw new ConflictException('Hợp đồng này không dùng phương thức ký OTP.');
    }
    if (!isCandidate && !isEmployerSigner) {
      throw new ForbiddenException('Bạn không có quyền ký hợp đồng này.');
    }

    if (contract.status === ContractStatus.SIGNED) return contract;
    if (contract.status !== ContractStatus.APPROVED) {
      throw new BadRequestException('Hợp đồng cần được thống nhất điều khoản trước khi ký điện tử.');
    }

    const rawDto = dto as any;
    const hasExplicitTriplet =
      rawDto.agreedToTerms !== undefined ||
      rawDto.agreedToElectronicSignature !== undefined ||
      rawDto.agreedToDataProcessing !== undefined;
    const hasExplicitPair =
      dto.acceptedContractTerms !== undefined ||
      dto.acceptedPlatformTerms !== undefined;
    const hasExplicitConsent = hasExplicitTriplet
      ? rawDto.agreedToTerms === true &&
        rawDto.agreedToElectronicSignature === true &&
        rawDto.agreedToDataProcessing === true
      : hasExplicitPair
        ? dto.acceptedContractTerms === true &&
          dto.acceptedPlatformTerms === true
        : true;

    if (!hasExplicitConsent) {
      throw new BadRequestException(
        'Vui lòng đồng ý đầy đủ với các điều khoản hợp đồng, chữ ký điện tử và quy định xử lý dữ liệu trước khi ký.',
      );
    }

    const now = new Date();
    const signerEmail = (isCandidate
      ? contract.application.candidate.user?.email
      : contract.application.job.recruiter?.user?.email)?.trim();

    // 1. Fast-fail OTP validation outside rollbackable transaction so brute-force attempts persist
    const initialOtp = signerEmail && await this.prisma.contractSigningOtp.findFirst({
      where: {
        contractId,
        userId,
        email: { equals: signerEmail, mode: 'insensitive' },
        isUsed: false,
        expiresAt: { gt: now },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!initialOtp) {
      throw new BadRequestException(
        'Mã xác thực OTP không tồn tại hoặc đã hết hạn (5 phút). Vui lòng bấm "Gửi lại mã OTP" để nhận mã mới.',
      );
    }

    if (initialOtp.attempts >= 3) {
      await this.prisma.contractSigningOtp.update({
        where: { id: initialOtp.id },
        data: { isUsed: true },
      });
      throw new BadRequestException(
        'Mã OTP này đã bị khóa do nhập sai quá 3 lần. Vui lòng yêu cầu mã OTP mới.',
      );
    }

    const trimmedOtp = dto.otpCode.trim();
    const hashedInput = crypto.createHash('sha256').update(trimmedOtp).digest('hex');
    const isOtpValid = initialOtp.otpCode === hashedInput || initialOtp.otpCode === trimmedOtp;
    if (!isOtpValid) {
      const remainingAttempts = 2 - initialOtp.attempts;
      await this.prisma.contractSigningOtp.updateMany({
        where: { id: initialOtp.id, isUsed: false, attempts: { lt: 3 } },
        data: { attempts: { increment: 1 } },
      });
      throw new BadRequestException(
        `Mã OTP không chính xác. Bạn còn ${remainingAttempts} lần thử trước khi mã bị hủy.`,
      );
    }

    const isCandidateSigning = isCandidate;
    const isEmployerSigning = isEmployerSigner;

    // 2. Lock contract row, consume OTP, compute seal from latest state, update with optimistic version & finalize
    const { updated, freshContract, willBeFullySigned, sha256Seal } =
      await this.prisma.$transaction(async (tx) => {
        await this.lockApplicationForSigning(tx, contractId);
        await tx.$queryRaw`SELECT id FROM contracts WHERE id = ${contractId} FOR UPDATE`;

        const fresh = await tx.contract.findUnique({
          where: { id: contractId },
          include: {
            application: {
              include: {
                job: {
                  select: {
                    id: true,
                    title: true,
                    expiryDate: true,
                    recruiterId: true,
                    recruiter: {
                      select: {
                        userId: true,
                        user: { select: { fullName: true, email: true } },
                        company: { select: { id: true, name: true, logoUrl: true, address: true } },
                      },
                    },
                  },
                },
                candidate: {
                  select: {
                    id: true,
                    userId: true,
                    fullName: true,
                    email: true,
                    phone: true,
                    address: true,
                    user: { select: { fullName: true, email: true } },
                  },
                },
              },
            },
            offer: true,
            warrantyClaim: { omit: { adminRecruiterName: true, adminRecruiterEmail: true } },
            histories: {
              orderBy: { createdAt: 'desc' },
              take: 20,
            },
          },
        });

        if (!fresh) {
          throw new NotFoundException('Hợp đồng không tồn tại.');
        }

        const access = await this.accessService.getContractActorAccess(userId, fresh.applicationId, tx);
        if (isCandidateSigning ? !access.isCandidate : !access.isEmployerSigner) {
          throw new ForbiddenException('Quyền ký hợp đồng đã thay đổi.');
        }

        if (fresh.signingMethod === ContractSigningMethod.ELECTRONIC && fresh.status === ContractStatus.SIGNED) {
          return { updated: fresh, freshContract: fresh, willBeFullySigned: true, sha256Seal: null };
        }
        if (fresh.signingMethod !== ContractSigningMethod.ELECTRONIC || fresh.status !== ContractStatus.APPROVED) {
          throw new BadRequestException('Hợp đồng cần được thống nhất điều khoản trước khi ký điện tử.');
        }

        const txNow = new Date();
        const txOtp = signerEmail && await tx.contractSigningOtp.findFirst({
          where: {
            contractId,
            userId,
            email: { equals: signerEmail, mode: 'insensitive' },
            isUsed: false,
            expiresAt: { gt: txNow },
          },
          orderBy: { createdAt: 'desc' },
        });

        // Stored codes are SHA-256 hashes; plaintext rows predate hashing.
        const txOtpMatches = txOtp && (txOtp.otpCode === hashedInput || txOtp.otpCode === trimmedOtp);
        if (!txOtp || !txOtpMatches || txOtp.attempts >= 3) {
          throw new BadRequestException('Mã OTP không còn hiệu lực. Vui lòng yêu cầu mã mới.');
        }

        if (this.verificationRequired && await tx.contractHistory.findFirst({
          where: { contractId, action: 'SCAN_PENDING_REVIEW' },
        })) {
          throw new ConflictException('Hợp đồng đang có bản scan chờ admin duyệt.');
        }
        const evidence = this.verificationRequired
          ? await this.verification!.signingEvidence(tx, fresh.application, isCandidateSigning ? undefined : userId, true)
          : undefined;
        const termsKey = this.signingTermsKey(fresh);
        const revision = await this.approvedRevision(fresh, tx);
        const evidenceKey = JSON.stringify([termsKey, evidence, ...(revision ? [revision.id] : [])]);
        if (txOtp.verificationKey !== evidenceKey) {
          throw new ConflictException('Điều khoản hoặc hồ sơ xác minh đã thay đổi. Vui lòng yêu cầu mã OTP mới.');
        }
        const previous = fresh.auditCertificate as { verification?: Record<string, unknown>; termsKey?: string } | null;
        const clearPrevious = Boolean(
          (previous?.termsKey && previous.termsKey !== termsKey)
          || (evidence && (previous?.termsKey !== termsKey
            || Object.entries(evidence).some(([key, value]) => previous?.verification?.[key] !== value))),
        );

        const consumedOtp = await tx.contractSigningOtp.updateMany({
          where: { id: txOtp.id, isUsed: false, attempts: { lt: 3 }, expiresAt: { gt: txNow } },
          data: { isUsed: true },
        });
        if (consumedOtp.count === 0) {
          throw new BadRequestException('Mã OTP không còn hiệu lực. Vui lòng yêu cầu mã mới.');
        }

        const data: Prisma.ContractUpdateManyMutationInput = {
          version: { increment: 1 },
        };
        if (clearPrevious) {
          data.candidateSignatureUrl = null;
          data.candidateSignedAt = null;
          data.candidateSignerIp = null;
          data.candidateSignerUserAgent = null;
          data.candidateOtpVerifiedAt = null;
          data.employerSignatureUrl = null;
          data.employerSignedAt = null;
          data.employerSignerIp = null;
          data.employerSignerUserAgent = null;
          data.employerOtpVerifiedAt = null;
        }
        if (isCandidateSigning) {
          data.candidateSignatureUrl = dto.signatureDataUrl;
          data.candidateSignedAt = txNow;
          data.candidateSignerIp = clientMeta.ip;
          data.candidateSignerUserAgent = clientMeta.userAgent;
          data.candidateOtpVerifiedAt = txNow;
        } else if (isEmployerSigning) {
          data.employerSignatureUrl = dto.signatureDataUrl;
          data.employerSignedAt = txNow;
          data.employerSignerIp = clientMeta.ip;
          data.employerSignerUserAgent = clientMeta.userAgent;
          data.employerOtpVerifiedAt = txNow;
        }

        const bothSigned = !clearPrevious && Boolean(
          (isCandidateSigning && (fresh.employerSignatureUrl || fresh.employerSignedAt)) ||
          (isEmployerSigning && (fresh.candidateSignatureUrl || fresh.candidateSignedAt)),
        );

        if (bothSigned) {
          data.status = ContractStatus.SIGNED;
        }

        const candidateName = evidence?.candidateName ?? fresh.application.candidate.fullName;
        const companyName = evidence?.companyName ?? fresh.application.job.recruiter?.company?.name ?? 'Doanh nghiệp tuyển dụng';
        const hashPayload = [
          fresh.contractNumber,
          fresh.jobTitle,
          fresh.salary.toString(),
          fresh.currency,
          fresh.startDate.toISOString(),
          candidateName,
          companyName,
          dto.signatureDataUrl,
          clientMeta.ip,
          txNow.toISOString(),
          txOtp.id,
        ].join('|');

        const seal = crypto.createHash('sha256').update(hashPayload).digest('hex');
        data.pdfSha256Hash = seal;

        const auditCertificate = {
          contractNumber: fresh.contractNumber,
          jobTitle: fresh.jobTitle,
          sha256Hash: seal,
          sealedAt: txNow.toISOString(),
          status: bothSigned ? 'FULLY_SIGNED' : 'PARTIALLY_SIGNED',
          termsKey,
          revisionId: revision?.id ?? null,
          ...(evidence ? { verification: evidence } : {}),
          signerAction: isCandidateSigning ? 'CANDIDATE_SIGNED' : 'EMPLOYER_SIGNED',
          candidate: {
            name: candidateName,
            email: fresh.application.candidate.user?.email || fresh.application.candidate.email,
            phone: fresh.application.candidate.phone,
            signedAt: isCandidateSigning ? txNow.toISOString() : clearPrevious ? null : fresh.candidateSignedAt?.toISOString() || null,
            signerIp: isCandidateSigning ? clientMeta.ip : clearPrevious ? null : fresh.candidateSignerIp || null,
            userAgent: isCandidateSigning ? clientMeta.userAgent : clearPrevious ? null : fresh.candidateSignerUserAgent || null,
            otpVerifiedAt: isCandidateSigning ? txNow.toISOString() : clearPrevious ? null : fresh.candidateOtpVerifiedAt?.toISOString() || null,
            verificationMethod: 'EMAIL_2FA_OTP',
            acceptedContractTerms: isCandidateSigning
              ? dto.acceptedContractTerms === true || rawDto.agreedToTerms === true
              : ((fresh.auditCertificate as any)?.candidate?.acceptedContractTerms === true),
            acceptedPlatformPolicies: isCandidateSigning
              ? dto.acceptedPlatformTerms === true ||
                (rawDto.agreedToElectronicSignature === true && rawDto.agreedToDataProcessing === true)
              : ((fresh.auditCertificate as any)?.candidate?.acceptedPlatformPolicies === true),
          },
          employer: {
            company: companyName,
            recruiterName: evidence?.signerName ?? fresh.application.job.recruiter?.user?.fullName ?? 'Đại diện tuyển dụng',
            email: fresh.application.job.recruiter?.user?.email,
            signedAt: isEmployerSigning ? txNow.toISOString() : clearPrevious ? null : fresh.employerSignedAt?.toISOString() || null,
            signerIp: isEmployerSigning ? clientMeta.ip : clearPrevious ? null : fresh.employerSignerIp || null,
            userAgent: isEmployerSigning ? clientMeta.userAgent : clearPrevious ? null : fresh.employerSignerUserAgent || null,
            otpVerifiedAt: isEmployerSigning ? txNow.toISOString() : clearPrevious ? null : fresh.employerOtpVerifiedAt?.toISOString() || null,
            verificationMethod: 'EMAIL_2FA_OTP',
            acceptedContractTerms: isEmployerSigning
              ? dto.acceptedContractTerms === true || rawDto.agreedToTerms === true
              : ((fresh.auditCertificate as any)?.employer?.acceptedContractTerms === true),
            acceptedPlatformPolicies: isEmployerSigning
              ? dto.acceptedPlatformTerms === true ||
                (rawDto.agreedToElectronicSignature === true && rawDto.agreedToDataProcessing === true)
              : ((fresh.auditCertificate as any)?.employer?.acceptedPlatformPolicies === true),
          },
          legalBasis: [
            'Điều 14 Bộ luật Lao động số 45/2019/QH14 (Công nhận giá trị pháp lý Hợp đồng lao động điện tử)',
            'Điều 22 & Điều 23 Luật Giao dịch điện tử số 20/2023/QH15 (Chữ ký điện tử nâng cao có xác thực 2FA)',
            'Quy chế Hoạt động & Quy định Giải quyết Tranh chấp nền tảng SmartRecruit AI (Mã: TERMS_OF_SERVICE & DISPUTE_POLICY)',
          ],
        };

        data.auditCertificate = auditCertificate as Prisma.InputJsonValue;

        const versioned = await tx.contract.updateMany({
          where: { id: contractId, version: fresh.version },
          data,
        });
        if (versioned.count === 0) {
          throw new ConflictException('Hợp đồng vừa được cập nhật đồng thời. Vui lòng thử lại.');
        }

        const res = await tx.contract.findUnique({ where: { id: contractId } });
        if (!res) {
          throw new NotFoundException('Hợp đồng không tồn tại.');
        }

        await tx.contractHistory.create({
          data: {
            contractId,
            action: bothSigned ? 'FULLY_SIGNED_ELECTRONIC_OTP' : 'PARTIALLY_SIGNED_ELECTRONIC_OTP',
            performedByUserId: userId,
            note: isCandidateSigning
              ? `Ứng viên đã xác thực OTP (${txOtp.email}) và ký điện tử thành công. Mã băm SHA-256: ${seal.slice(0, 16)}...`
              : `Nhà tuyển dụng đã xác thực OTP (${txOtp.email}) và ký điện tử thành công. Mã băm SHA-256: ${seal.slice(0, 16)}...`,
            snapshot: auditCertificate as Prisma.InputJsonValue,
          },
        });

        if (bothSigned) {
          await this.recordContractSigned(tx, fresh.id, fresh.applicationId, userId);
        }

        return {
          updated: res,
          freshContract: fresh,
          willBeFullySigned: bothSigned,
          sha256Seal: seal,
        };
      });

    if (!sha256Seal) return updated;

    // Notify other party
    const targetRecipientId = isCandidateSigning
      ? freshContract.application.job.recruiter?.userId
      : freshContract.application.candidate.userId;

    if (targetRecipientId) {
      try {
        await this.notificationsService.createNotification({
          recipientUserId: targetRecipientId,
          applicationId: freshContract.application.id,
          title: willBeFullySigned
            ? `Hợp đồng lao động đã hoàn tất ký kết bởi cả hai bên! (${freshContract.contractNumber})`
            : `Đối tác đã hoàn tất ký điện tử (${freshContract.contractNumber})`,
          message: willBeFullySigned
            ? `Hợp đồng lao động đã được xác thực 2FA OTP và niêm phong số an toàn. Mã xác thực SHA-256: ${sha256Seal.slice(0, 12)}...`
            : `${isCandidateSigning ? 'Ứng viên' : 'Nhà tuyển dụng'} đã ký số. Hợp đồng đang chờ chữ ký của bên còn lại.`,
          payload: { contractId: freshContract.id, contractNumber: freshContract.contractNumber, sha256: sha256Seal },
        });
      } catch (err) {
        this.logger.warn(`Failed to notify party about e-sign: ${err}`);
      }
    }

    return updated;
  }

  /**
   * 11. Public lookup of recorded signing status
   */
  async verifyContractPublic(lookupCode: string) {
    const code = lookupCode.trim();
    const isLookupCode = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(code);
    const contract = await this.prisma.contract.findUnique({
      where: isLookupCode ? { publicLookupCode: code } : { contractNumber: code },
      select: { contractNumber: true, status: true, signingMethod: true, candidateSignedAt: true, employerSignedAt: true },
    });
    if (!contract?.candidateSignedAt || !contract.employerSignedAt
      || (contract.status !== ContractStatus.SIGNED && contract.status !== ContractStatus.CANCELLED)) {
      return { verified: false, message: 'Không tìm thấy hợp đồng đã được ghi nhận ký với mã này.' } as const;
    }
    return {
      verified: true,
      contractNumber: contract.contractNumber,
      status: contract.status,
      signingMethod: contract.signingMethod,
      signedAt: new Date(Math.max(contract.candidateSignedAt.getTime(), contract.employerSignedAt.getTime())).toISOString(),
    } as const;
  }

  /**
   * 12. Admin: Get all contracts with forensic filters (Signing method: ELECTRONIC vs MANUAL)
   */
  private adminPage(query?: { page?: number; limit?: number }) {
    const page = Math.min(1_000_000, Math.max(1, Math.floor(Number(query?.page) || 1)));
    const limit = Math.min(50, Math.max(1, Math.floor(Number(query?.limit) || 20)));
    return { page, limit, skip: (page - 1) * limit };
  }

  private adminCreatedRange(from?: string, to?: string): Prisma.DateTimeFilter | undefined {
    const parse = (value: string) => {
      const parsed = new Date(`${value}T00:00:00+07:00`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(parsed.getTime())
        || new Date(parsed.getTime() + 7 * 3600_000).toISOString().slice(0, 10) !== value) {
        throw new BadRequestException('Ngày lọc phải là ngày hợp lệ theo định dạng YYYY-MM-DD.');
      }
      return parsed;
    };
    const gte = from ? parse(from) : undefined;
    const end = to ? parse(to) : undefined;
    if (gte && end && gte > end) throw new BadRequestException('Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.');
    return gte || end ? { gte, lt: end ? new Date(end.getTime() + 86_400_000) : undefined } : undefined;
  }

  async getAdminContracts(query?: {
    search?: string;
    signingMethod?: ContractSigningMethod;
    status?: ContractStatus;
    page?: number;
    limit?: number;
    dateFrom?: string;
    dateTo?: string;
  }) {
    const { page, limit, skip } = this.adminPage(query);
    const where: Prisma.ContractWhereInput = {
      signingMethod: query?.signingMethod,
      status: query?.status,
      createdAt: this.adminCreatedRange(query?.dateFrom, query?.dateTo),
    };
    const search = query?.search?.trim();
    if (search) {
      const match = { contains: search, mode: 'insensitive' } as const;
      where.OR = [
        { contractNumber: match }, { jobTitle: match }, { adminCandidateName: match },
        { adminCandidateEmail: match }, { adminCompanyName: match },
      ];
    }

    const [total, items, groups] = await this.prisma.$transaction((tx) => Promise.all([
      tx.contract.count({ where }),
      tx.contract.findMany({
        where, skip, take: limit, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        select: {
          id: true, contractNumber: true, jobTitle: true, signingMethod: true, status: true,
          createdAt: true, pdfSha256Hash: true,
          adminCandidateName: true, adminCandidateEmail: true, adminCompanyName: true,
        },
      }),
      tx.contract.groupBy({ by: ['signingMethod', 'status'], where, _count: { _all: true } }),
    ]), { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    const metrics = { electronicCount: 0, manualCount: 0, smartCaCount: 0, signedCount: 0 };
    for (const group of groups) {
      if (group.signingMethod === ContractSigningMethod.ELECTRONIC) metrics.electronicCount += group._count._all;
      if (group.signingMethod === ContractSigningMethod.MANUAL) metrics.manualCount += group._count._all;
      if (group.signingMethod === ContractSigningMethod.SMARTCA) metrics.smartCaCount += group._count._all;
      if (group.status === ContractStatus.SIGNED) metrics.signedCount += group._count._all;
    }
    return { items, total, page, limit, totalPages: Math.ceil(total / limit), metrics };
  }

  /**
   * 13. Admin: Get in-depth forensic investigation dossier for any contract (Both MANUAL and ELECTRONIC)
   */
  async getContractForensics(contractId: string) {
    const contract = await this.prisma.contract.findUnique({
      where: { id: contractId },
      include: {
        application: {
          include: {
            job: {
              select: {
                id: true,
                title: true,
                expiryDate: true,
                recruiter: {
                  select: {
                    userId: true,
                    user: { select: { fullName: true, email: true, phone: true } },
                    company: { select: { id: true, name: true, logoUrl: true, address: true } },
                  },
                },
              },
            },
            candidate: {
              select: {
                id: true,
                userId: true,
                fullName: true,
                email: true,
                phone: true,
                address: true,
                user: { select: { fullName: true, email: true } },
              },
            },
            offer: true,
            disputes: {
              orderBy: { createdAt: 'desc' },
              include: {
                reportedByUser: { select: { fullName: true, email: true } },
              },
            },
          },
        },
        histories: {
          orderBy: { createdAt: 'desc' },
        },
        signingOtps: {
          orderBy: { createdAt: 'desc' },
          take: 20,
        },
      },
    });

    if (!contract) {
      throw new NotFoundException('Hợp đồng không tồn tại.');
    }

    // Enrich histories with performer user details
    const performerIds = Array.from(
      new Set(
        contract.histories
          .map((h) => h.performedByUserId)
          .filter((id): id is string => Boolean(id)),
      ),
    );

    const performers = performerIds.length > 0
      ? await this.prisma.user.findMany({
          where: { id: { in: performerIds } },
          select: {
            id: true,
            fullName: true,
            email: true,
            userRoles: { select: { role: { select: { code: true } } } },
          },
        })
      : [];

    const performerMap = new Map(
      performers.map((p) => [
        p.id,
        {
          id: p.id,
          fullName: p.fullName,
          email: p.email,
          role: p.userRoles[0]?.role.code || 'USER',
        },
      ]),
    );

    const enrichedHistories = contract.histories.map((h) => ({
      ...h,
      performer: h.performedByUserId ? performerMap.get(h.performedByUserId) || null : null,
    }));

    // Mask OTP code in signingOtps for forensic security
    const sanitizedOtps = contract.signingOtps.map((otp) => ({
      id: otp.id,
      email: otp.email,
      createdAt: otp.createdAt,
      expiresAt: otp.expiresAt,
      isUsed: otp.isUsed,
      attempts: otp.attempts,
      maskedCode: `****${otp.otpCode.slice(-2)}`,
    }));

    // Discrepancy analysis between agreed Offer terms and final Contract terms
    const offer = contract.application.offer;
    const discrepancies: { field: string; offerValue: any; contractValue: any; severity: 'INFO' | 'WARNING' | 'CRITICAL' }[] = [];

    if (offer) {
      if (Number(offer.salary) !== Number(contract.salary)) {
        discrepancies.push({
          field: 'Mức lương cơ bản (Salary)',
          offerValue: `${Number(offer.salary).toLocaleString('vi-VN')} ${offer.currency}`,
          contractValue: `${Number(contract.salary).toLocaleString('vi-VN')} ${contract.currency}`,
          severity: 'CRITICAL',
        });
      }
      if (contract.application.job.title && contract.application.job.title !== contract.jobTitle) {
        discrepancies.push({
          field: 'Chức danh vị trí (Job Title)',
          offerValue: contract.application.job.title,
          contractValue: contract.jobTitle,
          severity: 'WARNING',
        });
      }
      if (offer.workType && offer.workType !== contract.workType) {
        discrepancies.push({
          field: 'Hình thức làm việc (Work Type)',
          offerValue: offer.workType,
          contractValue: contract.workType,
          severity: 'INFO',
        });
      }
      if (offer.startDate && new Date(offer.startDate).toISOString().slice(0, 10) !== new Date(contract.startDate).toISOString().slice(0, 10)) {
        discrepancies.push({
          field: 'Ngày bắt đầu làm việc (Start Date)',
          offerValue: new Date(offer.startDate).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }),
          contractValue: new Date(contract.startDate).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }),
          severity: 'WARNING',
        });
      }
    }

    return {
      contract: await this.contractDocument(contract),
      isManual: contract.signingMethod === ContractSigningMethod.MANUAL,
      isElectronic: contract.signingMethod === ContractSigningMethod.ELECTRONIC,
      enrichedHistories,
      sanitizedOtps,
      discrepancies,
      forensicSummary: {
        signingMethod: contract.signingMethod,
        isSealed: Boolean(contract.pdfSha256Hash),
        sha256Hash: contract.pdfSha256Hash,
        status: contract.status,
        auditCertificate: contract.auditCertificate,
        candidateSigned: Boolean(contract.candidateSignedAt),
        candidateSignedAt: contract.candidateSignedAt,
        employerSigned: Boolean(contract.employerSignedAt),
        employerSignedAt: contract.employerSignedAt,
        signedPdfUrl: contract.signedPdfUrl,
        contractPdfUrl: contract.contractPdfUrl,
      },
    };
  }

  /**
   * Mechanism 4: Get recruitment warranty status and eligibility (30-day policy)
   */
  async getWarrantyStatus(userId: string, contractId: string) {
    const { contract, isRecruiter, isCandidate, isAdmin } = await this.findContractWithAccess(userId, contractId);
    if (!isRecruiter && !isCandidate && !isAdmin) {
      throw new ForbiddenException('Bạn không có quyền kiểm tra bảo hành hợp đồng này.');
    }

    const startDate = new Date(contract.startDate);
    const now = new Date();
    // 30 days warranty period from startDate
    const warrantyEnd = new Date(startDate.getTime() + 30 * 24 * 60 * 60 * 1000);
    const daysRemaining = Math.max(0, Math.ceil((warrantyEnd.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)));
    const isWithinWindow = now >= new Date(startDate.getTime() - 7 * 24 * 60 * 60 * 1000) && now <= warrantyEnd;

    const existingClaim = await this.prisma.warrantyClaim.findUnique({
      where: { contractId },
      omit: { adminRecruiterName: true, adminRecruiterEmail: true },
    });

    // Eligible for a new claim only if recruiter, contract is signed, no existing active claim, and within window
    const isEligible = isRecruiter && contract.status === ContractStatus.SIGNED && !existingClaim && isWithinWindow;

    return {
      contractId: contract.id,
      contractNumber: contract.contractNumber,
      jobTitle: contract.jobTitle,
      candidateName: contract.application.candidate.fullName,
      candidateUserId: contract.application.candidate.userId,
      startDate: contract.startDate,
      warrantyEnd,
      daysRemaining,
      isWithinWindow,
      isSigned: contract.status === ContractStatus.SIGNED,
      isWarrantyClaimed: contract.isWarrantyClaimed,
      isEligible,
      existingClaim,
    };
  }

  /**
   * Mechanism 4 (Recruiter): Submit B2B recruitment warranty claim (Status -> PENDING)
   * Note: Does NOT automatically refund. Requires Admin review and approval.
   */
  async claimWarranty(recruiterUserId: string, contractId: string, dto: ClaimWarrantyDto) {
    const { contract, isRecruiter } = await this.findContractWithAccess(recruiterUserId, contractId);
    if (!isRecruiter) {
      throw new ForbiddenException('Chỉ nhà tuyển dụng của vị trí này mới có quyền yêu cầu bảo hành.');
    }

    if (contract.status !== ContractStatus.SIGNED) {
      throw new BadRequestException('Chỉ có thể kích hoạt bảo hành cho hợp đồng đã ký kết thành công.');
    }

    const existingClaim = await this.prisma.warrantyClaim.findUnique({
      where: { contractId },
    });

    if (existingClaim) {
      if (existingClaim.status === WarrantyClaimStatus.APPROVED) {
        throw new BadRequestException('Hợp đồng này đã được Ban Quản trị phê duyệt bảo hành và bồi hoàn trước đó.');
      }
      if (existingClaim.status === WarrantyClaimStatus.PENDING) {
        throw new BadRequestException('Hợp đồng này đang có yêu cầu bảo hành chờ Ban Quản trị xét duyệt.');
      }
      if (existingClaim.status === WarrantyClaimStatus.REJECTED) {
        throw new BadRequestException(
          'Yêu cầu bảo hành cho hợp đồng này đã bị Ban Quản trị từ chối sau khi thẩm định. Để khiếu nại thêm, vui lòng liên hệ bộ phận CSKH.',
        );
      }
    }

    const startDate = new Date(contract.startDate);
    const now = new Date();
    // Allow claim at most 1 day before start date (in case candidate announces no-show in advance)
    const minClaimDate = new Date(startDate.getTime() - 24 * 60 * 60 * 1000);
    if (now < minClaimDate) {
      throw new BadRequestException(
        `Chưa đến ngày nhận việc (${startDate.toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}). Không thể yêu cầu bảo hành sự cố trước ngày tiếp nhận công việc.`,
      );
    }

    const warrantyEnd = new Date(startDate.getTime() + 30 * 24 * 60 * 60 * 1000);
    if (now > warrantyEnd) {
      throw new BadRequestException('Hợp đồng đã quá thời hạn bảo hành 30 ngày kể từ ngày bắt đầu nhận việc.');
    }

    const claimNumber = `WAR-${now.getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const compensationType = dto.compensationType || WarrantyCompensationType.CREDIT_REFUND;

    const claim = await this.prisma.$transaction(async (tx) => {
      const recruiter = await tx.user.findUnique({
        where: { id: recruiterUserId }, select: { fullName: true, email: true },
      });
      // 1. Create WarrantyClaim in PENDING state
      const createdClaim = await tx.warrantyClaim.create({
        data: {
          claimNumber,
          contractId,
          recruiterUserId,
          adminRecruiterName: recruiter?.fullName ?? null,
          adminRecruiterEmail: recruiter?.email ?? null,
          companyId: contract.application.job.recruiter?.company?.id || null,
          reason: dto.reason,
          compensationType,
          note: dto.note?.trim() || null,
          evidenceUrl: dto.evidenceUrl || null,
          status: WarrantyClaimStatus.PENDING,
          creditRefunded: 0,
          daysExtended: 0,
          resolvedAt: null,
        },
      });

      // 2. Log to contract history
      const reasonLabel = dto.reason === WarrantyReason.NO_SHOW
        ? 'Ứng viên không đến nhận việc ngày đầu (First-day No-Show)'
        : 'Ứng viên tự ý nghỉ việc trong vòng 30 ngày thử việc (Early Resignation)';

      await tx.contractHistory.create({
        data: {
          contractId,
          action: 'WARRANTY_CLAIM_SUBMITTED',
          performedByUserId: recruiterUserId,
          note: `Doanh nghiệp gửi yêu cầu bảo hành tuyển dụng (${claimNumber}): Lý do "${reasonLabel}". Hồ sơ đang chờ Ban Quản trị sàn (Admin) thẩm định và phê duyệt bồi hoàn.`,
          snapshot: {
            claimId: createdClaim.id,
            claimNumber,
            reason: dto.reason,
            compensationType,
            note: dto.note || null,
            evidenceUrl: dto.evidenceUrl || null,
          },
        },
      });

      return createdClaim;
    });

    // 3. Notifications to Recruiter & Candidate
    try {
      await this.notificationsService.createNotification({
        recipientUserId: recruiterUserId,
        applicationId: contract.application.id,
        title: `Đã tiếp nhận yêu cầu bảo hành (${claimNumber})`,
        message: `Yêu cầu bảo hành cho vị trí "${contract.jobTitle}" đã được gửi lên hệ thống và đang chờ Ban Quản trị thẩm định đối soát trong 24h làm việc.`,
        payload: { contractId, claimNumber, compensationType, status: 'PENDING' },
      });
    } catch (err) {
      this.logger.warn(`Failed to notify recruiter about warranty submission: ${err}`);
    }

    if (contract.application.candidate.userId) {
      try {
        await this.notificationsService.createNotification({
          recipientUserId: contract.application.candidate.userId,
          applicationId: contract.application.id,
          title: `Thông báo cập nhật nhận việc vị trí ${contract.jobTitle}`,
          message: `Nhà tuyển dụng đã gửi yêu cầu bảo hành do ghi nhận sự cố tiếp nhận công việc. Bạn có thể xem chi tiết hoặc gửi ý kiến phản hồi trong vòng 48h.`,
          payload: { contractId, claimNumber, status: 'PENDING' },
        });
      } catch (err) {
        this.logger.warn(`Failed to notify candidate about warranty submission: ${err}`);
      }
    }

    return claim;
  }

  /**
   * Mechanism 4 (Candidate): Candidate provides counter-explanation or confirmation
   */
  async candidateRespondWarranty(candidateUserId: string, contractId: string, dto: CandidateWarrantyFeedbackDto) {
    const { contract, isCandidate } = await this.findContractWithAccess(candidateUserId, contractId);
    if (!isCandidate) {
      throw new ForbiddenException('Chỉ ứng viên của hợp đồng này mới có quyền gửi phản hồi.');
    }

    const claim = await this.prisma.warrantyClaim.findUnique({
      where: { contractId },
    });

    if (!claim) {
      throw new NotFoundException('Không tìm thấy hồ sơ yêu cầu bảo hành cho hợp đồng này.');
    }

    if (claim.status !== WarrantyClaimStatus.PENDING) {
      throw new ConflictException('Hồ sơ bảo hành đã được xử lý hoặc đóng, không thể gửi thêm phản hồi.');
    }

    if (claim.candidateResponse) {
      throw new ConflictException('Bạn đã gửi phản hồi cho hồ sơ bảo hành này.');
    }

    const updatedClaim = await this.prisma.$transaction(async (tx) => {
      const responsePayload = dto.evidenceUrl
        ? `${dto.feedback.trim()}\n\n[BẰNG CHỨNG ĐỐI CHẤT: ${dto.evidenceUrl}]`
        : dto.feedback.trim();

      const updated = await tx.warrantyClaim.updateMany({
        where: { id: claim.id, status: WarrantyClaimStatus.PENDING, candidateResponse: null },
        data: {
          candidateResponse: responsePayload,
          candidateRespondedAt: new Date(),
        },
      });

      if (updated.count !== 1) {
        throw new ConflictException('Hồ sơ đã được xử lý hoặc đã có phản hồi.');
      }

      await tx.contractHistory.create({
        data: {
          contractId,
          action: 'WARRANTY_CANDIDATE_FEEDBACK',
          performedByUserId: candidateUserId,
          note: `Ứng viên gửi phản hồi đối chất về yêu cầu bảo hành (${claim.claimNumber}): "${dto.feedback.trim()}".`,
          snapshot: {
            claimId: claim.id,
            candidateResponse: dto.feedback.trim(),
            evidenceUrl: dto.evidenceUrl || null,
          },
        },
      });

      return tx.warrantyClaim.findUniqueOrThrow({
        where: { id: claim.id },
        omit: { adminRecruiterName: true, adminRecruiterEmail: true },
      });
    });

    // Notify Recruiter
    const recruiterUserId = contract.application.job.recruiter?.userId;
    if (recruiterUserId) {
      try {
        await this.notificationsService.createNotification({
          recipientUserId: recruiterUserId,
          applicationId: contract.application.id,
          title: `Ứng viên đã phản hồi yêu cầu bảo hành (${claim.claimNumber})`,
          message: `Ứng viên ${contract.application.candidate.fullName} đã gửi văn bản đối chất / giải trình. Ban Quản trị sẽ tổng hợp để ra quyết định thẩm định.`,
          payload: { contractId, claimNumber: claim.claimNumber },
        });
      } catch (err) {
        this.logger.warn(`Failed to notify recruiter about candidate feedback: ${err}`);
      }
    }

    return updatedClaim;
  }

  /**
   * Mechanism 4 (Admin): Get all warranty claims with filters and metrics
   */
  async getAdminWarrantyClaims(query?: {
    status?: WarrantyClaimStatus;
    search?: string;
    page?: number;
    limit?: number;
    dateFrom?: string;
    dateTo?: string;
  }) {
    const { page, limit, skip } = this.adminPage(query);
    const where: Prisma.WarrantyClaimWhereInput = {
      status: query?.status,
      createdAt: this.adminCreatedRange(query?.dateFrom, query?.dateTo),
    };
    const search = query?.search?.trim();
    if (search) {
      const match = { contains: search, mode: 'insensitive' } as const;
      where.OR = [
        { claimNumber: match },
        { adminRecruiterName: match }, { adminRecruiterEmail: match },
        { contract: { contractNumber: match } }, { contract: { jobTitle: match } },
        { contract: { adminCandidateName: match } }, { contract: { adminCandidateEmail: match } },
        { contract: { adminCompanyName: match } },
      ];
    }

    const [rows, total, pending, approved, rejected] = await this.prisma.$transaction((tx) => Promise.all([
      tx.warrantyClaim.findMany({
        where, skip, take: limit, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: {
          id: true, claimNumber: true, contractId: true, recruiterUserId: true, compensationType: true,
          reason: true, note: true, status: true, creditRefunded: true, daysExtended: true,
          candidateResponse: true, candidateRespondedAt: true, createdAt: true,
          adminRecruiterName: true, adminRecruiterEmail: true,
          contract: { select: { contractNumber: true, jobTitle: true, adminCandidateName: true, adminCompanyName: true } },
        },
      }),
      tx.warrantyClaim.count({ where }),
      tx.warrantyClaim.count({ where: { status: WarrantyClaimStatus.PENDING } }),
      tx.warrantyClaim.count({ where: { status: WarrantyClaimStatus.APPROVED } }),
      tx.warrantyClaim.count({ where: { status: WarrantyClaimStatus.REJECTED } }),
    ]), { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });

    const items = rows.map(({ adminRecruiterName, adminRecruiterEmail, contract, ...row }) => ({
      ...row,
      recruiterUser: {
        id: row.recruiterUserId, fullName: adminRecruiterName ?? '', email: adminRecruiterEmail ?? '',
      },
      contract: {
        contractNumber: contract.contractNumber, jobTitle: contract.jobTitle,
        candidateName: contract.adminCandidateName, employerName: contract.adminCompanyName,
      },
    }));
    return { items, total, page, limit, totalPages: Math.ceil(total / limit), metrics: { pending, approved, rejected } };
  }

  /**
   * Mechanism 4 (Admin): Get single warranty claim detail with forensic audit
   */
  async getAdminWarrantyClaimDetail(claimId: string) {
    const claim = await this.prisma.warrantyClaim.findUnique({
      where: { id: claimId },
      include: {
        contract: {
          include: {
            application: {
              include: {
                job: {
                  select: {
                    id: true,
                    title: true,
                    expiryDate: true,
                    recruiter: {
                      select: {
                        userId: true,
                        user: { select: { fullName: true, email: true, phone: true } },
                        company: { select: { id: true, name: true, logoUrl: true, address: true } },
                      },
                    },
                  },
                },
                candidate: {
                  select: {
                    id: true,
                    userId: true,
                    fullName: true,
                    email: true,
                    phone: true,
                    address: true,
                  },
                },
              },
            },
            histories: {
              orderBy: { createdAt: 'desc' },
            },
          },
        },
        recruiterUser: {
          select: {
            id: true,
            fullName: true,
            email: true,
            phone: true,
          },
        },
        company: {
          select: {
            id: true,
            name: true,
            logoUrl: true,
            address: true,
          },
        },
      },
    });

    if (!claim) {
      throw new NotFoundException('Hồ sơ bảo hành không tồn tại.');
    }

    return claim;
  }

  /**
   * Mechanism 4 (Admin): Approve warranty claim & trigger credit refund + job extension
   */
  async adminApproveWarranty(adminUserId: string, claimId: string, dto: AdminResolveWarrantyDto) {
    const claim = await this.prisma.warrantyClaim.findUnique({
      where: { id: claimId },
      include: {
        contract: {
          include: {
            application: {
              include: {
                job: {
                  select: {
                    id: true,
                    title: true,
                    expiryDate: true,
                    status: true,
                    closeReason: true,
                    recruiter: {
                      select: {
                        userId: true,
                        company: { select: { id: true } },
                      },
                    },
                  },
                },
                candidate: {
                  select: { id: true, userId: true, fullName: true },
                },
              },
            },
          },
        },
      },
    });

    if (!claim) {
      throw new NotFoundException('Hồ sơ bảo hành không tồn tại.');
    }

    if (claim.status !== WarrantyClaimStatus.PENDING) {
      throw new ConflictException('Hồ sơ bảo hành đã được xử lý. Vui lòng tải lại.');
    }

    const now = new Date();
    const contract = claim.contract;

    // CV-unlock credit is billing-service state: check eligibility up front (same
    // rule as before: an ACTIVE paid EMPLOYER entitlement), then send the credit
    // command through the outbox inside the approval transaction below.
    const recruiterEntitlement = this.entitlementsService
      ? await this.entitlementsService.getEffectiveEntitlement(
          claim.recruiterUserId,
          'EMPLOYER' as never,
        )
      : null;
    const canCreditCvUnlock = Boolean(
      this.outbox &&
        recruiterEntitlement?.entitlementId &&
        !recruiterEntitlement.isVirtualFree,
    );

    const result = await this.prisma.$transaction(async (tx) => {
      const decision = await tx.warrantyClaim.updateMany({
        where: { id: claimId, status: WarrantyClaimStatus.PENDING },
        data: {
          status: WarrantyClaimStatus.APPROVED,
          creditRefunded: 0,
          daysExtended: 30,
          adminNote: dto.adminNote?.trim() || null,
          resolvedByUserId: adminUserId,
          resolvedAt: now,
        },
      });

      if (decision.count !== 1) {
        throw new ConflictException('Hồ sơ bảo hành đã được xử lý. Vui lòng tải lại.');
      }

      // 3. Mark contract as claimed and CANCELLED, and synchronize application & job state
      await tx.contract.update({
        where: { id: contract.id },
        data: {
          isWarrantyClaimed: true,
          status: ContractStatus.CANCELLED,
        },
      });

      await tx.application.update({
        where: { id: contract.application.id },
        data: {
          currentStage: ApplicationStage.REJECTED,
          hrDecision: HrDecision.REJECTED,
        },
      });

      await tx.applicationStatusHistory.create({
        data: {
          applicationId: contract.application.id,
          previousStage: contract.application.currentStage,
          newStage: ApplicationStage.REJECTED,
          changedByUserId: adminUserId,
          note: 'Đã phê duyệt yêu cầu bảo hành tuyển dụng — Hủy trạng thái trúng tuyển và mở lại chỉ tiêu tuyển dụng.',
        },
      });

      // Compensate: Refund 1 CV Unlock credit (only on ACTIVE paid EMPLOYER entitlement) & extend job posting by 30 days.
      // billing-service applies it idempotently (requestId = warranty:<claimId>).
      if (canCreditCvUnlock && this.outbox) {
        const command: QuotaCreditRequestedV1 = {
          userId: claim.recruiterUserId,
          audience: 'EMPLOYER',
          quotaField: 'cvUnlockRemaining',
          amount: 1,
          requestId: `warranty:${claim.id}`,
          featureCode: 'WARRANTY_REFUND',
          refType: 'WARRANTY_CLAIM',
          refId: claim.id,
          occurredAt: now.toISOString(),
        };
        await this.outbox.enqueue(
          BILLING_ROUTING_KEYS.QUOTA_CREDIT_REQUESTED,
          command as unknown as Prisma.InputJsonValue,
          tx,
        );
      }

      const creditRefunded = canCreditCvUnlock ? 1 : 0;
      const refundMessage = creditRefunded
        ? 'Đã cộng 1 lượt mở khóa CV.'
        : 'Không cộng lượt mở khóa CV do không có gói còn hiệu lực.';

      // Extend job posting by 30 days (ensure at least 30 days from now if already expired) and reopen if QUOTA_REACHED
      await tx.$queryRaw`SELECT id FROM job_postings WHERE id = ${contract.application.job.id} FOR UPDATE`;
      const jobPosting = await tx.jobPosting.findUniqueOrThrow({ where: { id: contract.application.job.id } });
      const currentExpiry = jobPosting.expiryDate || new Date();
      const baseExpiry = currentExpiry > now ? currentExpiry : now;
      const newExpiry = new Date(baseExpiry.getTime() + 30 * 24 * 60 * 60 * 1000);
      const reopenJob =
        jobPosting.status === JobStatus.CLOSED &&
        jobPosting.closeReason === JobCloseReason.QUOTA_REACHED;

      await tx.jobPosting.update({
        where: { id: jobPosting.id },
        data: {
          expiryDate: newExpiry,
          ...(reopenJob
            ? {
                status: JobStatus.PUBLISHED,
                closedAt: null,
                closeReason: null,
              }
            : {}),
        },
      });

      // 4. Log to contract history
      await tx.contractHistory.create({
        data: {
          contractId: contract.id,
          action: 'WARRANTY_APPROVED_BY_ADMIN',
          performedByUserId: adminUserId,
          note: `Quản trị viên (Admin) đã phê duyệt yêu cầu bảo hành (${claim.claimNumber}). ${refundMessage} Đã gia hạn tin tuyển dụng 30 ngày. Ghi chú Admin: ${dto.adminNote || 'Hồ sơ hợp lệ'}`,
          snapshot: {
            claimId: claim.id,
            claimNumber: claim.claimNumber,
            adminNote: dto.adminNote || null,
            creditRefunded,
            daysExtended: 30,
          },
        },
      });

      // 5. Candidate Sanction: Apply contract breach penalty for NO_SHOW or EARLY_RESIGNATION
      const candidateProfileId = contract.application?.candidateId || contract.application?.candidate?.id;
      if (candidateProfileId) {
        const isNoShow = claim.reason === WarrantyReason.NO_SHOW;
        const deductPoints = isNoShow ? 20 : 15;
        const freezeDays = isNoShow ? 14 : 7;
        const freezeUntil = new Date(now.getTime() + freezeDays * 24 * 60 * 60 * 1000);

        const currentCand = await tx.candidateProfile.findUnique({
          where: { id: candidateProfileId },
          select: { id: true, userId: true, reliabilityScore: true, strikeCount: true },
        });

        if (currentCand) {
          const currentScore = currentCand.reliabilityScore ?? 100;
          const newScore = Math.max(0, currentScore - deductPoints);

          await tx.candidateProfile.update({
            where: { id: candidateProfileId },
            data: {
              reliabilityScore: newScore,
              strikeCount: { increment: 1 },
              suspendedUntil: freezeUntil,
            },
          });
        }
      }

      return tx.warrantyClaim.update({ where: { id: claimId }, data: { creditRefunded } });
    });

    // 6. Notifications
    try {
      await this.notificationsService.createNotification({
        recipientUserId: claim.recruiterUserId,
        applicationId: contract.application.id,
        title: `Bảo hành tuyển dụng được PHÊ DUYỆT (${claim.claimNumber})`,
        message: `Ban Quản trị đã duyệt bồi hoàn bảo hành cho vị trí "${contract.jobTitle}". ${result.creditRefunded ? 'Đã cộng 1 lượt mở khóa CV.' : 'Không cộng lượt mở khóa CV do không có gói còn hiệu lực.'} Tin tuyển dụng được gia hạn thêm 30 ngày.`,
        payload: { contractId: contract.id, claimNumber: claim.claimNumber, status: 'APPROVED' },
      });
    } catch (err) {
      this.logger.warn(`Failed to notify recruiter about approval: ${err}`);
    }

    if (contract.application.candidate.userId) {
      const isNoShow = claim.reason === WarrantyReason.NO_SHOW;
      const deductPoints = isNoShow ? 20 : 15;
      const freezeDays = isNoShow ? 14 : 7;
      try {
        await this.notificationsService.createNotification({
          recipientUserId: contract.application.candidate.userId,
          applicationId: contract.application.id,
          title: `Chế tài vi phạm cam kết hợp đồng (${isNoShow ? 'Bùng việc' : 'Nghỉ việc sớm'})`,
          message: `Doanh nghiệp đã được duyệt yêu cầu bảo hành hợp đồng "${contract.jobTitle}". Hệ thống đã ghi nhận 1 lần vi phạm, trừ ${deductPoints} điểm Tin cậy và tạm dừng quyền ứng tuyển ${freezeDays} ngày theo Quy chế Nền tảng.`,
          payload: { contractId: contract.id, claimNumber: claim.claimNumber, status: 'APPROVED' },
        });
      } catch (err) {
        this.logger.warn(`Failed to notify candidate about warranty approval: ${err}`);
      }
    }

    return result;
  }

  /**
   * Mechanism 4 (Admin): Reject warranty claim with reason
   */
  async adminRejectWarranty(adminUserId: string, claimId: string, dto: AdminResolveWarrantyDto) {
    const claim = await this.prisma.warrantyClaim.findUnique({
      where: { id: claimId },
      include: {
        contract: {
          include: {
            application: {
              include: {
                candidate: { select: { fullName: true } },
              },
            },
          },
        },
      },
    });

    if (!claim) {
      throw new NotFoundException('Hồ sơ bảo hành không tồn tại.');
    }

    if (claim.status !== WarrantyClaimStatus.PENDING) {
      throw new ConflictException('Hồ sơ bảo hành đã được xử lý. Vui lòng tải lại.');
    }

    const now = new Date();
    const contract = claim.contract;
    const adminNote = dto.adminNote?.trim() || 'Hồ sơ bảo hành không đáp ứng điều kiện hoặc bằng chứng không hợp lệ theo quy chế sàn.';

    const rejectedClaim = await this.prisma.$transaction(async (tx) => {
      const decision = await tx.warrantyClaim.updateMany({
        where: { id: claimId, status: WarrantyClaimStatus.PENDING },
        data: {
          status: WarrantyClaimStatus.REJECTED,
          adminNote,
          resolvedByUserId: adminUserId,
          resolvedAt: now,
        },
      });

      if (decision.count !== 1) {
        throw new ConflictException('Hồ sơ bảo hành đã được xử lý. Vui lòng tải lại.');
      }

      await tx.contractHistory.create({
        data: {
          contractId: contract.id,
          action: 'WARRANTY_REJECTED_BY_ADMIN',
          performedByUserId: adminUserId,
          note: `Quản trị viên (Admin) đã TỪ CHỐI yêu cầu bảo hành (${claim.claimNumber}). Lý do: "${adminNote}". Không phát sinh bồi hoàn Credit.`,
          snapshot: {
            claimId: claim.id,
            claimNumber: claim.claimNumber,
            adminNote,
          },
        },
      });

      return tx.warrantyClaim.findUniqueOrThrow({ where: { id: claimId } });
    });

    // Notify Recruiter about rejection
    try {
      await this.notificationsService.createNotification({
        recipientUserId: claim.recruiterUserId,
        applicationId: contract.application.id,
        title: `Yêu cầu bảo hành bị TỪ CHỐI (${claim.claimNumber})`,
        message: `Yêu cầu bảo hành cho vị trí "${contract.jobTitle}" đã bị từ chối sau khi Ban Quản trị thẩm định. Lý do: "${adminNote}".`,
        payload: { contractId: contract.id, claimNumber: claim.claimNumber, status: 'REJECTED', adminNote },
      });
    } catch (err) {
      this.logger.warn(`Failed to notify recruiter about rejection: ${err}`);
    }

    return rejectedClaim;
  }
}

