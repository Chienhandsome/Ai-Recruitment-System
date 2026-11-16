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
import { ESignContractDto, UploadSignedContractDto } from './dto/sign-contract.dto';
import {
  ClaimWarrantyDto,
  CandidateWarrantyFeedbackDto,
  AdminResolveWarrantyDto,
} from './dto/claim-warranty.dto';

import { ContractVerificationService } from '../contract-verification/contract-verification.service';

import { SmartCaGateway } from './smartca/smartca.gateway';

type PendingScan = {
  certificate: {
    sha256Hash: string;
    manualScan: { signedPdfUrl: string; pages?: unknown[] };
  };
  evidence: Awaited<ReturnType<ContractVerificationService['signingEvidence']>>;
  version: number;
  updatedAt: string;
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
  ) {}

  private async assertSmartCaDraft(userId: string, pdfId?: string | null) {
    this.smartCa?.assertEnabled();
    const pdf = pdfId && /^smartca:[0-9a-f-]{36}$/i.test(pdfId)
      ? await this.prisma.smartCaPdf.findFirst({ where: { id: pdfId.slice(8), ownerId: userId } }) : null;
    if (!pdf) {
      throw new BadRequestException('Hãy tải PDF riêng tư dành cho SmartCA lên trước.');
    }
    return pdf;
  }

  private assertOtherSigningMethod(contract: Contract) {
    if (contract.signingMethod === ContractSigningMethod.SMARTCA) {
      throw new BadRequestException('Hợp đồng này phải ký bằng VNPT SmartCA.');
    }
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
    const side = context.isCandidate ? 'CANDIDATE' : context.isRecruiter ? 'EMPLOYER' : null;
    return { ...context, side, termsKey: this.smartCaTermsKey(context.contract) };
  }

  async smartCaSigningContext(userId: string, contractId: string) {
    this.smartCa?.assertEnabled();
    const context = await this.smartCaContext(userId, contractId);
    if (!context.side) throw new ForbiddenException('Bạn không phải người ký hợp đồng.');
    if (context.contract.status !== ContractStatus.APPROVED) {
      throw new ConflictException('Ứng viên cần đồng ý với bản PDF trước khi ký.');
    }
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
    return { ...context, side: context.side, evidence };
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
    const employer = attempt.side === 'EMPLOYER';
    const expectedActor = employer ? contract.application.job.recruiter?.userId : contract.application.candidate.userId;
    if (attempt.userId !== expectedActor || (!employer && !contract.employerSignedAt)) {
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
        auditCertificate: { signingMethod: 'SMARTCA', verification: evidence, finalAttemptId: attempt.id },
      },
    });
    await tx.contractHistory.create({
      data: {
        contractId: contract.id, performedByUserId: attempt.userId,
        action: employer ? 'SMARTCA_EMPLOYER_SIGNED' : 'SMARTCA_FULLY_SIGNED',
        snapshot: { attemptId: attempt.id, pdfSha256: attempt.outputSha256 },
      },
    });
    if (!employer) await this.finalizeHiredApplication(tx, contract.applicationId, attempt.userId);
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
    if (file.mimetype !== 'application/pdf') {
      throw new BadRequestException(
        'Chỉ chấp nhận định dạng tệp PDF (application/pdf) cho mẫu hợp đồng tải lên.',
      );
    }

    const sha256Hash = crypto.createHash('sha256').update(file.buffer).digest('hex');
    const safeOriginalName = (file.originalname || 'contract.pdf').replace(/[^a-zA-Z0-9._-]/g, '_');
    const savedFileName = `contract_tpl_${Date.now()}_${sha256Hash.slice(0, 10)}_${
      safeOriginalName.toLowerCase().endsWith('.pdf') ? safeOriginalName : `${safeOriginalName}.pdf`
    }`;
    const apiBase = process.env.RECRUITMENT_PUBLIC_API_URL || 'http://localhost:3001/api';
    let url = `${apiBase}/disputes/evidence-file/${savedFileName}`;

    try {
      const uploadDir = fs.existsSync(path.resolve(process.cwd(), 'backend', 'uploads'))
        ? path.resolve(process.cwd(), 'backend', 'uploads', 'evidence')
        : path.resolve(process.cwd(), 'uploads', 'evidence');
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
        const uploaded: any = await this.supabaseStorage.uploadObject({
          bucket,
          objectPath,
          buffer: file.buffer,
          mimeType: file.mimetype,
          maxFileSizeMb: 15,
          allowedMimeTypes: ['application/pdf'],
          upsert: true,
        });
        if (uploaded?.signedUrl || uploaded?.publicUrl || uploaded?.url) {
          url = uploaded.signedUrl || uploaded.publicUrl || uploaded.url;
        }
      } catch (err) {
        this.logger.warn(`Supabase upload fallback to local evidence URL for custom contract PDF: ${err}`);
      }
    }

    return {
      url,
      fileName: file.originalname,
      size: file.size,
      sha256Hash,
    };
  }

  private get verificationRequired() {
    return process.env.CONTRACT_VERIFICATION_REQUIRED === 'true';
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

  /**
   * Helper: Generate unique human-readable contract number
   */
  private generateContractNumber(): string {
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    return `HDLD-${dateStr}-${randomSuffix}`;
  }

  /**
   * Helper: Finalize application stage to HIRED and check job quota auto-close
   * Triggered only when the contract is officially SIGNED by both parties.
   */
  private async finalizeHiredApplication(
    tx: Prisma.TransactionClient,
    applicationId: string,
    performedByUserId: string,
  ) {
    const application = await tx.application.findUnique({
      where: { id: applicationId },
      include: {
        job: {
          select: {
            id: true,
            title: true,
            targetHires: true,
            autoCloseOnQuota: true,
            status: true,
            recruiter: { select: { userId: true } },
          },
        },
      },
    });

    if (!application) return;

    const jobId = application.job?.id;
    if (jobId && (tx as any).$queryRaw) {
      await (tx as any)
        .$queryRaw`SELECT id FROM job_postings WHERE id = ${jobId} FOR UPDATE`;
    }

    if (application.currentStage !== ApplicationStage.HIRED) {
      await tx.application.update({
        where: { id: applicationId },
        data: {
          currentStage: ApplicationStage.HIRED,
          hrDecision: HrDecision.ACCEPTED,
        },
      });

      await tx.applicationStatusHistory.create({
        data: {
          applicationId,
          previousStage: application.currentStage,
          newStage: ApplicationStage.HIRED,
          changedByUserId: performedByUserId,
          note: 'Hợp đồng lao động đã hoàn tất ký kết chính thức bởi cả hai bên. Ứng viên chính thức chuyển sang giai đoạn Đã tuyển dụng (HIRED).',
        },
      });
    }

    const job = jobId
      ? await tx.jobPosting.findUnique({
          where: { id: jobId },
          select: {
            id: true,
            title: true,
            targetHires: true,
            autoCloseOnQuota: true,
            status: true,
            recruiter: { select: { userId: true } },
          },
        })
      : application.job;

    if (job && job.autoCloseOnQuota && job.status === JobStatus.PUBLISHED) {
      const hiredCount = await tx.application.count({
        where: {
          jobId: job.id,
          currentStage: ApplicationStage.HIRED,
        },
      });

      if (hiredCount >= job.targetHires) {
        await tx.jobPosting.update({
          where: { id: job.id },
          data: {
            status: JobStatus.CLOSED,
            closeReason: JobCloseReason.QUOTA_REACHED,
            closedAt: new Date(),
          },
        });

        const recruiterUserId = job.recruiter?.userId;
        if (recruiterUserId) {
          try {
            await this.notificationsService.createNotification({
              recipientUserId: recruiterUserId,
              title: `Đã tuyển đủ chỉ tiêu: ${job.title}`,
              message: `Vị trí tuyển dụng '${job.title}' đã đạt đủ chỉ tiêu (${hiredCount}/${job.targetHires}) sau khi hoàn tất ký hợp đồng và đã được tự động đóng. Toàn bộ ứng viên còn lại trong quy trình được bảo lưu an toàn trong Talent Pool.`,
              payload: { jobId: job.id, type: 'QUOTA_REACHED' },
            });
          } catch (err) {
            this.logger.warn(`Failed to dispatch quota notification: ${err}`);
          }
        }
      }
    }
  }

  /**
   * Helper: verify user has access to contract
   */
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
        warrantyClaim: true,
        histories: {
          orderBy: { createdAt: 'desc' },
          take: 20,
        },
      },
    });

    if (!contract) {
      throw new NotFoundException('Hợp đồng không tồn tại.');
    }

    let isRecruiter = contract.application.job.recruiter?.userId === userId;
    const isCandidate = contract.application.candidate.userId === userId;
    if (!isRecruiter && !isCandidate && this.prisma.recruiterProfile?.findUnique) {
      const actingRecruiter = await this.prisma.recruiterProfile.findUnique({
        where: { userId },
        select: { companyId: true },
      });
      const jobCompanyId =
        contract.application.job.recruiter?.companyId ??
        contract.application.job.recruiter?.company?.id;
      if (actingRecruiter?.companyId && jobCompanyId && actingRecruiter.companyId === jobCompanyId) {
        isRecruiter = true;
      }
    }

    let isAdmin = false;
    if (!isRecruiter && !isCandidate) {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          userRoles: { select: { role: { select: { code: true } } } },
        },
      });
      isAdmin = user?.userRoles.some((ur) => ur.role.code === 'ADMIN') ?? false;
    }

    if (!isRecruiter && !isCandidate && !isAdmin) {
      throw new ForbiddenException('Bạn không có quyền truy cập hợp đồng này.');
    }

    return { contract, isRecruiter, isCandidate, isAdmin };
  }

  /**
   * 1. Create contract draft from application & offer
   */
  async createContract(recruiterUserId: string, dto: CreateContractDto) {
    const scope = await this.accessService.recruiterApplicationWhere(recruiterUserId);
    const application = await this.prisma.application.findFirst({
      where: { AND: [scope, { id: dto.applicationId }] },
      include: {
        job: { select: { id: true, title: true, recruiterId: true } },
        offer: true,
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
    });

    if (!application) {
      throw new NotFoundException('Hồ sơ ứng tuyển không tồn tại hoặc bạn không có quyền truy cập.');
    }

    // Existing contract check
    const existing = await this.prisma.contract.findUnique({
      where: { applicationId: application.id },
    });
    if (existing) {
      return this.getContractById(recruiterUserId, existing.id);
    }

    const offer = application.offer;
    if (!offer || offer.status !== OfferStatus.ACCEPTED) {
      throw new BadRequestException(
        'Ứng viên cần chấp nhận Thư mời nhận việc (Offer) trước khi khởi tạo hợp đồng lao động.',
      );
    }

    if (dto.signingMethod === ContractSigningMethod.SMARTCA) {
      await this.assertSmartCaDraft(recruiterUserId, dto.contractPdfUrl || null);
    }
    if (dto.signingMethod === ContractSigningMethod.ELECTRONIC || dto.signingMethod === ContractSigningMethod.SMARTCA) {
      await this.verifyElectronicSigningEntitlement(recruiterUserId);
    }

    const jobTitle = dto.jobTitle || application.job.title;
    const salary = dto.salary !== undefined
      ? new Prisma.Decimal(dto.salary)
      : (offer ? offer.salary : new Prisma.Decimal(0));
    const salaryPeriod = dto.salaryPeriod || offer?.salaryPeriod || 'MONTHLY';
    const currency = dto.currency || offer?.currency || 'VND';
    const startDate = dto.startDate ? new Date(dto.startDate) : (offer ? offer.startDate : new Date());
    const rawWorkType = dto.workType || offer?.workType;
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

    const workLocation = dto.workLocation || offer?.workLocation || null;
    const benefits = dto.benefits || offer?.benefits || null;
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

    const created = await this.prisma.$transaction(async (tx) => {
      const contract = await tx.contract.create({
        data: {
          contractNumber,
          applicationId: application.id,
          offerId: offer?.id || dto.offerId || null,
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
        include: {
          application: {
            include: {
              job: {
                select: {
                  title: true,
                  recruiter: { select: { company: true } },
                },
              },
              candidate: true,
            },
          },
          offer: true,
          histories: true,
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
          },
        },
      });

      return contract;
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

    let isRecruiter = contract.application.job.recruiter?.userId === userId;
    if (!isRecruiter) {
      const actingRecruiter = await this.prisma.recruiterProfile.findUnique({
        where: { userId },
        select: { companyId: true },
      });
      if (
        actingRecruiter?.companyId &&
        contract.application.job.recruiter?.company?.id &&
        actingRecruiter.companyId === contract.application.job.recruiter.company.id
      ) {
        isRecruiter = true;
      }
    }

    const isCandidate = contract.application.candidate.userId === userId;

    let isAdmin = false;
    if (!isRecruiter && !isCandidate) {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          userRoles: { select: { role: { select: { code: true } } } },
        },
      });
      isAdmin = user?.userRoles.some((ur) => ur.role.code === 'ADMIN') ?? false;
    }

    if (!isRecruiter && !isCandidate && !isAdmin) {
      throw new ForbiddenException('Bạn không có quyền truy cập hợp đồng này.');
    }

    return { contract, isRecruiter, isCandidate, isAdmin };
  }

  /**
   * 3. Get contract by contract ID
   */
  async getContractById(userId: string, contractId: string) {
    return this.findContractWithAccess(userId, contractId);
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

    // If was in REVISION_REQUESTED, bump version and reset to DRAFT
    if (contract.status === ContractStatus.REVISION_REQUESTED) {
      data.version = contract.version + 1;
      data.status = ContractStatus.DRAFT;
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if ((tx as any).$queryRaw) {
        await (tx as any)
          .$queryRaw`SELECT id FROM contracts WHERE id = ${contractId} FOR UPDATE`;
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
  async sendContract(recruiterUserId: string, contractId: string) {
    const { contract, isRecruiter } = await this.findContractWithAccess(recruiterUserId, contractId);
    if (!isRecruiter) {
      throw new ForbiddenException('Chỉ nhà tuyển dụng mới có quyền gửi hợp đồng.');
    }

    if (
      contract.status !== ContractStatus.DRAFT &&
      contract.status !== ContractStatus.REVISION_REQUESTED
    ) {
      throw new BadRequestException(
        `Chỉ có thể gửi hợp đồng đang ở trạng thái Nháp hoặc Đang xin sửa (hiện tại: ${contract.status}).`,
      );
    }

    const smartCaPdf = contract.signingMethod === ContractSigningMethod.SMARTCA
      ? await this.assertSmartCaDraft(recruiterUserId, contract.contractPdfUrl)
      : null;

    const updated = await this.prisma.$transaction(async (tx) => {
      if ((tx as any).$queryRaw) {
        await (tx as any)
          .$queryRaw`SELECT id FROM contracts WHERE id = ${contractId} FOR UPDATE`;
      }
      if (smartCaPdf) {
        const fresh = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
        if (fresh.status !== contract.status || this.smartCaTermsKey(fresh) !== this.smartCaTermsKey(contract)) {
          throw new ConflictException('Hợp đồng đã thay đổi. Hãy tải lại trước khi gửi.');
        }
      }
      const res = await tx.contract.update({
        where: { id: contractId },
        data: {
          status: ContractStatus.PENDING_REVIEW,
        },
      });

      await tx.contractHistory.create({
        data: {
          contractId,
          action: 'SENT_FOR_REVIEW',
          ...(smartCaPdf ? { snapshot: { pdfId: smartCaPdf.id, sha256: smartCaPdf.sha256, termsKey: this.smartCaTermsKey(contract) } } : {}),
          performedByUserId: recruiterUserId,
          note: 'Nhà tuyển dụng đã gửi hợp đồng để ứng viên xem xét.',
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
      throw new BadRequestException(
        `Không thể yêu cầu sửa đổi khi hợp đồng ở trạng thái ${contract.status}.`,
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if ((tx as any).$queryRaw) {
        await (tx as any)
          .$queryRaw`SELECT id FROM contracts WHERE id = ${contractId} FOR UPDATE`;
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
  async approveContract(candidateUserId: string, contractId: string) {
    const { contract, isCandidate } = await this.findContractWithAccess(candidateUserId, contractId);
    if (!isCandidate) {
      throw new ForbiddenException('Chỉ ứng viên nhận hợp đồng mới có quyền phê duyệt.');
    }

    if (contract.status !== ContractStatus.PENDING_REVIEW) {
      throw new BadRequestException(
        `Không thể phê duyệt khi hợp đồng ở trạng thái ${contract.status}.`,
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if ((tx as any).$queryRaw) {
        await (tx as any)
          .$queryRaw`SELECT id FROM contracts WHERE id = ${contractId} FOR UPDATE`;
      }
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
      if (current.status !== ContractStatus.APPROVED || current.version !== contract.version
        || current.updatedAt.getTime() !== contract.updatedAt.getTime()) {
        throw new ConflictException('Cần dùng phiên bản hợp đồng đã được hai bên thống nhất.');
      }
      const evidence = await this.verification!.signingEvidence(tx, contract.application, undefined, true);
      const existing = await tx.contractHistory.findFirst({ where: { contractId: contract.id, action: 'SCAN_PENDING_REVIEW' } });
      if (existing) throw new ConflictException('Hợp đồng đã có bản scan đang chờ duyệt.');
      const history = await tx.contractHistory.create({
        data: {
          contractId: contract.id,
          performedByUserId: uploaderId,
          action: 'SCAN_PENDING_REVIEW',
          snapshot: { certificate, evidence, version: current.version, updatedAt: current.updatedAt.toISOString() },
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
        candidateName: pending.evidence.candidateName, signerName: pending.evidence.signerName,
        companyName: pending.evidence.companyName,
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
        this.assertOtherSigningMethod(contract);
        const evidence = await this.verification!.signingEvidence(tx, contract.application, undefined, true);
        if (Object.entries(evidence).some(([key, value]) => pending.evidence[key as keyof typeof evidence] !== value)) {
          throw new ConflictException('Hồ sơ xác minh đã thay đổi. Vui lòng từ chối để yêu cầu nộp lại.');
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
              ...certificate, verification: evidence, approvedById: adminId, approvedAt: now.toISOString(),
              uploadedById: review.performedByUserId,
            } as Prisma.InputJsonValue,
          },
        });
        await this.finalizeHiredApplication(tx, contract.applicationId, review.performedByUserId ?? adminId);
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

  async uploadSignedContract(
    recruiterUserId: string,
    contractId: string,
    dto: UploadSignedContractDto,
    clientMeta?: { ip: string; userAgent: string },
  ) {
    const { contract, isRecruiter } = await this.findContractWithAccess(recruiterUserId, contractId);
    this.assertOtherSigningMethod(contract);
    if (!isRecruiter) {
      throw new ForbiddenException('Chỉ nhà tuyển dụng mới có quyền upload bản scan hợp đồng đã ký.');
    }

    const now = new Date();
    const uploaderIp = clientMeta?.ip || '127.0.0.1';
    const uploaderUserAgent = clientMeta?.userAgent || 'Web Browser';

    // Compute cryptographic SHA-256 seal for the manual scanned PDF upload
    const hashPayload = [
      contract.contractNumber,
      contract.jobTitle,
      contract.salary.toString(),
      contract.currency,
      dto.signedPdfUrl.trim(),
      uploaderIp,
      now.toISOString(),
      'MANUAL_SCAN_SIGNING',
    ].join('|');
    const sha256Seal = crypto.createHash('sha256').update(hashPayload).digest('hex');

    const auditCertificate = {
      contractNumber: contract.contractNumber,
      jobTitle: contract.jobTitle,
      signingMethod: 'MANUAL',
      sha256Hash: sha256Seal,
      sealedAt: now.toISOString(),
      status: 'FULLY_SIGNED_MANUAL',
      manualScan: {
        signedPdfUrl: dto.signedPdfUrl.trim(),
        uploadedByRecruiterName: contract.application.job.recruiter?.user?.fullName || 'Đại diện tuyển dụng',
        uploadedByEmail: contract.application.job.recruiter?.user?.email,
        uploadedAt: now.toISOString(),
        uploaderIp,
        userAgent: uploaderUserAgent,
        internalNote: dto.note || null,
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

    if (this.verificationRequired) {
      throw new BadRequestException('Vui lòng tải tệp scan trực tiếp để admin đối chiếu nội dung đã lưu.');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if ((tx as any).$queryRaw) {
        await (tx as any)
          .$queryRaw`SELECT id FROM contracts WHERE id = ${contractId} FOR UPDATE`;
      }
      const res = await tx.contract.update({
        where: { id: contractId, signingMethod: { not: ContractSigningMethod.SMARTCA } },
        data: {
          status: ContractStatus.SIGNED,
          signedPdfUrl: dto.signedPdfUrl.trim(),
          pdfSha256Hash: sha256Seal,
          employerSignedAt: now,
          candidateSignedAt: now,
          employerSignerIp: uploaderIp,
          employerSignerUserAgent: uploaderUserAgent,
          auditCertificate: auditCertificate as Prisma.InputJsonValue,
        },
      });

      await tx.contractHistory.create({
        data: {
          contractId,
          action: 'SIGNED_MANUAL_SCAN',
          performedByUserId: recruiterUserId,
          note: dto.note
            ? `HR đã upload bản scan hợp đồng có chữ ký tay và mộc đỏ: "${dto.note}". Mã băm SHA-256: ${sha256Seal.slice(0, 16)}...`
            : `HR đã upload bản scan hợp đồng có chữ ký tay và mộc đỏ. Mã băm SHA-256: ${sha256Seal.slice(0, 16)}...`,
          snapshot: auditCertificate as Prisma.InputJsonValue,
        },
      });

      await this.finalizeHiredApplication(tx, contract.applicationId, recruiterUserId);

      return res;
    });

    // Notify candidate
    if (contract.application.candidate.userId) {
      try {
        await this.notificationsService.createNotification({
          recipientUserId: contract.application.candidate.userId,
          applicationId: contract.application.id,
          title: `Hợp đồng lao động chính thức đã hoàn tất ký kết!`,
          message: `Bản hợp đồng đã ký (${contract.contractNumber}) đã được cập nhật lên hệ thống. Bạn có thể tải về lưu trữ bất cứ lúc nào.`,
          payload: { contractId: contract.id, signedPdfUrl: dto.signedPdfUrl },
        });
      } catch (err) {
        this.logger.warn(`Failed to notify candidate about signed scan: ${err}`);
      }
    }

    return updated;
  }

  /**
   * 8b. Manual signing: Recruiter uploads multiple image/PDF scan files
   * Directly stores files, computes SHA-256 seal across all pages, and builds forensic page records
   */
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
    this.assertOtherSigningMethod(contract);
    if (!isRecruiter) {
      throw new ForbiddenException('Chỉ nhà tuyển dụng mới có quyền upload bản scan hợp đồng đã ký.');
    }

    if (this.verificationRequired) {
      if (contract.status !== ContractStatus.APPROVED) {
        throw new ConflictException('Hợp đồng cần được thống nhất điều khoản trước khi gửi bản scan.');
      }
      await this.verification!.signingEvidence(this.prisma, contract.application);
      const pending = await this.prisma.contractHistory.findFirst({
        where: { contractId, action: 'SCAN_PENDING_REVIEW' },
      });
      if (pending) throw new ConflictException('Hợp đồng đã có bản scan đang chờ duyệt.');
    }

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
      if (!allowedScanMimes.includes(file.mimetype)) {
        throw new BadRequestException(
          `Định dạng file '${file.mimetype}' không hợp lệ. Chỉ hỗ trợ PDF, JPG, PNG hoặc WEBP.`,
        );
      }
      if (!file.buffer || file.buffer.length === 0) {
        throw new BadRequestException('File bản scan không được rỗng.');
      }
    }

    const useObjectStorage = Boolean(this.supabaseStorage?.isConfigured());
    if (!useObjectStorage && (this.verificationRequired || process.env.NODE_ENV === 'production')) {
      throw new ServiceUnavailableException(
        'Dịch vụ lưu trữ đối tượng dùng chung chưa được cấu hình cho bản scan hợp đồng.',
      );
    }

    const contractScanBucket = process.env.SUPABASE_CONTRACTS_BUCKET || 'contracts';
    const apiBase = process.env.RECRUITMENT_PUBLIC_API_URL || 'http://localhost:3001/api';
    const uploadStamp = this.verificationRequired ? crypto.randomUUID() : now.getTime();
    let targetDir: string | null = null;
    if (!useObjectStorage) {
      this.logger.warn(
        `Supabase Storage is not configured; falling back to local disk for contract ${contractId} scans (non-production only).`,
      );
      targetDir = path.join(process.cwd(), 'uploads', 'contracts', contractId);
      if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true });
      }
    }

    // Upload each page to shared object storage (or dev local fallback) and record SHA-256 checksum
    const pages = await Promise.all(
      files.map(async (file, idx) => {
        const pageNumber = idx + 1;
        const rawExt = path.extname(file.originalname).toLowerCase();
        const ext =
          rawExt ||
          (file.mimetype.includes('png')
            ? '.png'
            : file.mimetype.includes('webp')
              ? '.webp'
              : file.mimetype.includes('pdf')
                ? '.pdf'
                : '.jpg');
        const pageHash = crypto.createHash('sha256').update(file.buffer).digest('hex');
        const pageUrl = `${apiBase}/contracts/${contractId}/scan-page/${pageNumber}`;

        if (useObjectStorage && this.supabaseStorage) {
          const objectPath = `contracts/${contractId}/page-${pageNumber}-${uploadStamp}${ext}`;
          const uploaded = await this.supabaseStorage.uploadObject({
            bucket: contractScanBucket,
            objectPath,
            buffer: file.buffer,
            mimeType: file.mimetype,
            maxFileSizeMb: 15,
            allowedMimeTypes: allowedScanMimes,
            upsert: !this.verificationRequired,
            requirePrivateBucket: this.verificationRequired,
          });
          return {
            pageNumber,
            fileName: file.originalname,
            mimeType: file.mimetype,
            fileSizeBytes: file.size,
            sha256Hash: pageHash,
            storageBucket: uploaded.bucket,
            objectPath: uploaded.objectPath,
            url: pageUrl,
          };
        }

        const savedFileName = `page-${pageNumber}${ext}`;
        const targetPath = path.join(targetDir!, savedFileName);
        fs.writeFileSync(targetPath, file.buffer);

        const isImage = file.mimetype.startsWith('image/');
        const dataUrl =
          isImage && file.buffer.length <= 6 * 1024 * 1024
            ? `data:${file.mimetype};base64,${file.buffer.toString('base64')}`
            : undefined;

        return {
          pageNumber,
          fileName: file.originalname,
          mimeType: file.mimetype,
          fileSizeBytes: file.size,
          sha256Hash: pageHash,
          url: pageUrl,
          dataUrl,
        };
      }),
    );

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

    if (this.verificationRequired) {
      try {
        return await this.queueSignedScan(contract, recruiterUserId, auditCertificate as Prisma.InputJsonValue);
      } catch (error) {
        await Promise.allSettled(pages.map((page) =>
          page.objectPath && this.supabaseStorage?.removeResume(page.objectPath, contractScanBucket),
        ));
        throw error;
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if ((tx as any).$queryRaw) {
        await (tx as any)
          .$queryRaw`SELECT id FROM contracts WHERE id = ${contractId} FOR UPDATE`;
      }
      const res = await tx.contract.update({
        where: { id: contractId, signingMethod: { not: ContractSigningMethod.SMARTCA } },
        data: {
          status: ContractStatus.SIGNED,
          signedPdfUrl: primaryScanUrl,
          pdfSha256Hash: multiFileSha256,
          employerSignedAt: now,
          candidateSignedAt: now,
          employerSignerIp: uploaderIp,
          employerSignerUserAgent: uploaderUserAgent,
          auditCertificate: auditCertificate as Prisma.InputJsonValue,
        },
      });

      await tx.contractHistory.create({
        data: {
          contractId,
          action: 'SIGNED_MANUAL_SCAN',
          performedByUserId: recruiterUserId,
          note: note
            ? `HR đã tải lên ${pages.length} trang ảnh scan hợp đồng đã ký và đóng mộc đỏ: "${note}". Mã băm SHA-256 niêm phong: ${multiFileSha256.slice(0, 16)}...`
            : `HR đã tải lên ${pages.length} trang ảnh scan hợp đồng đã ký và đóng mộc đỏ. Mã băm SHA-256 niêm phong: ${multiFileSha256.slice(0, 16)}...`,
          snapshot: auditCertificate as Prisma.InputJsonValue,
        },
      });

      await this.finalizeHiredApplication(tx, contract.applicationId, recruiterUserId);

      return res;
    });

    // Notify candidate
    if (contract.application.candidate.userId) {
      try {
        await this.notificationsService.createNotification({
          recipientUserId: contract.application.candidate.userId,
          applicationId: contract.application.id,
          title: `Hợp đồng lao động chính thức đã hoàn tất ký kết!`,
          message: `Bản scan hợp đồng gồm ${pages.length} trang đã được tải lên hệ thống. Bạn có thể kiểm tra từng trang và báo cáo nếu ảnh bị mờ.`,
          payload: { contractId: contract.id, signedPdfUrl: primaryScanUrl, totalPages: pages.length },
        });
      } catch (err) {
        this.logger.warn(`Failed to notify candidate about signed scan files: ${err}`);
      }
    }

    return updated;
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
    const { contract, isCandidate, isRecruiter } = await this.findContractWithAccess(userId, contractId);
    if (!isCandidate && !isRecruiter) throw new ForbiddenException();
    const verificationUrl = isCandidate ? '/candidate/verification' : '/recruiter/verification';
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
    const { contract, isCandidate, isRecruiter } = await this.findContractWithAccess(userId, contractId);
    this.assertOtherSigningMethod(contract);
    if (!isCandidate && !isRecruiter) {
      throw new ForbiddenException('Bạn không có quyền thực hiện xác thực trên hợp đồng này.');
    }

    if (contract.status === ContractStatus.SIGNED) {
      throw new BadRequestException('Hợp đồng này đã được ký kết hoàn tất.');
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
      return tx.contractSigningOtp.create({
        data: { contractId, userId, email: recipientEmail, otpCode, expiresAt: new Date(now + 300_000), verificationKey: verification && JSON.stringify([this.signingTermsKey(contract), verification]) },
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
      message: `Mã OTP xác thực gồm 6 chữ số đã được gửi đến email ${recipientEmail}.`,
      expiresAt: otp.expiresAt,
      destinationEmail: recipientEmail,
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
    const { contract, isRecruiter, isCandidate } = await this.findContractWithAccess(userId, contractId);
    this.assertOtherSigningMethod(contract);
    if (!isCandidate && !isRecruiter) {
      throw new ForbiddenException('Bạn không có quyền ký hợp đồng này.');
    }

    if (contract.status !== ContractStatus.APPROVED && contract.status !== ContractStatus.PENDING_REVIEW) {
      if (contract.status === ContractStatus.SIGNED) {
        throw new BadRequestException('Hợp đồng này đã hoàn tất ký kết.');
      }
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
    if (initialOtp.otpCode !== trimmedOtp) {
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
    const isEmployerSigning = isRecruiter;

    // 2. Lock contract row, consume OTP, compute seal from latest state, update with optimistic version & finalize
    const { updated, freshContract, willBeFullySigned, sha256Seal } =
      await this.prisma.$transaction(async (tx) => {
        if ((tx as any).$queryRaw) {
          await (tx as any)
            .$queryRaw`SELECT id FROM contracts WHERE id = ${contractId} FOR UPDATE`;
        }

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
            warrantyClaim: true,
            histories: {
              orderBy: { createdAt: 'desc' },
              take: 20,
            },
          },
        });

        if (!fresh) {
          throw new NotFoundException('Hợp đồng không tồn tại.');
        }

        this.assertOtherSigningMethod(fresh);
        if (fresh.status !== ContractStatus.APPROVED && fresh.status !== ContractStatus.PENDING_REVIEW) {
          if (fresh.status === ContractStatus.SIGNED) {
            throw new BadRequestException('Hợp đồng này đã hoàn tất ký kết.');
          }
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

        if (!txOtp || txOtp.otpCode !== trimmedOtp || txOtp.attempts >= 3) {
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
        const termsKey = evidence && this.signingTermsKey(fresh);
        const evidenceKey = evidence && JSON.stringify([termsKey, evidence]);
        if (evidence && txOtp.verificationKey !== evidenceKey) {
          throw new ConflictException('Hồ sơ xác minh đã thay đổi. Vui lòng yêu cầu mã OTP mới.');
        }
        const previous = fresh.auditCertificate as { verification?: Record<string, unknown>; termsKey?: string } | null;
        const clearPrevious = !!evidence && (previous?.termsKey !== termsKey || Object.entries(evidence).some(([key, value]) => previous?.verification?.[key] !== value));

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
          ...(evidence ? { verification: evidence, termsKey } : {}),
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
          await this.finalizeHiredApplication(tx, fresh.applicationId, userId);
        }

        return {
          updated: res,
          freshContract: fresh,
          willBeFullySigned: bothSigned,
          sha256Seal: seal,
        };
      });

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
   * 11. Public Verification Portal: Validate contract integrity and SHA-256 seal (No Auth Required)
   */
  async verifyContractPublic(contractNumber: string) {
    const contract = await this.prisma.contract.findUnique({
      where: { contractNumber: contractNumber.trim() },
      include: {
        application: {
          include: {
            job: {
              select: {
                title: true,
                recruiter: {
                  select: {
                    user: { select: { fullName: true } },
                    company: { select: { name: true } },
                  },
                },
              },
            },
            candidate: {
              select: {
                fullName: true,
              },
            },
          },
        },
      },
    });

    if (!contract) {
      return {
        verified: false,
        message: `Không tìm thấy văn bản hợp đồng với mã hiệu: "${contractNumber}". Vui lòng kiểm tra lại số hợp đồng.`,
      };
    }

    const isSealed = Boolean(contract.pdfSha256Hash);
    const isSigned = contract.status === ContractStatus.SIGNED;

    return {
      verified: true,
      contractNumber: contract.contractNumber,
      jobTitle: contract.jobTitle,
      status: contract.status,
      isLegallyBinding: isSigned && isSealed,
      sha256Hash: contract.pdfSha256Hash,
      candidate: {
        fullName: contract.application.candidate.fullName,
        signedAt: contract.candidateSignedAt,
        isSigned: Boolean(contract.candidateSignedAt),
        otpVerified: Boolean(contract.candidateOtpVerifiedAt),
      },
      employer: {
        companyName: contract.application.job.recruiter?.company?.name || 'Doanh nghiệp tuyển dụng',
        recruiterName: contract.application.job.recruiter?.user?.fullName,
        signedAt: contract.employerSignedAt,
        isSigned: Boolean(contract.employerSignedAt),
        otpVerified: Boolean(contract.employerOtpVerifiedAt),
      },
      legalComplianceText: 'Hợp đồng được giao kết điện tử và chứng thực toàn vẹn căn cứ theo Điều 14 Bộ luật Lao động 2019 và Điều 22, 23 Luật Giao dịch điện tử 2023.',
      verifiedAt: new Date().toISOString(),
    };
  }

  /**
   * 12. Admin: Get all contracts with forensic filters (Signing method: ELECTRONIC vs MANUAL)
   */
  async getAdminContracts(query?: {
    search?: string;
    signingMethod?: ContractSigningMethod;
    status?: ContractStatus;
    page?: number;
    limit?: number;
  }) {
    const page = Math.max(1, Number(query?.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(query?.limit) || 20));
    const skip = (page - 1) * limit;

    const where: Prisma.ContractWhereInput = {};

    if (query?.signingMethod) {
      where.signingMethod = query.signingMethod;
    }

    if (query?.status) {
      where.status = query.status;
    }

    if (query?.search?.trim()) {
      const s = query.search.trim();
      where.OR = [
        { contractNumber: { contains: s, mode: 'insensitive' } },
        { jobTitle: { contains: s, mode: 'insensitive' } },
        { application: { candidate: { fullName: { contains: s, mode: 'insensitive' } } } },
        { application: { candidate: { email: { contains: s, mode: 'insensitive' } } } },
        { application: { job: { recruiter: { company: { name: { contains: s, mode: 'insensitive' } } } } } },
      ];
    }

    const [total, contracts] = await Promise.all([
      this.prisma.contract.count({ where }),
      this.prisma.contract.findMany({
        where,
        skip,
        take: limit,
        orderBy: { updatedAt: 'desc' },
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
                      company: { select: { id: true, name: true, logoUrl: true } },
                    },
                  },
                },
              },
              candidate: {
                select: {
                  id: true,
                  fullName: true,
                  email: true,
                  phone: true,
                },
              },
              offer: {
                select: {
                  salary: true,
                  currency: true,
                  startDate: true,
                },
              },
              disputes: {
                select: {
                  id: true,
                  disputeNumber: true,
                  status: true,
                  category: true,
                },
              },
            },
          },
          _count: {
            select: {
              histories: true,
              signingOtps: true,
            },
          },
        },
      }),
    ]);

    return {
      items: contracts,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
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
          offerValue: new Date(offer.startDate).toLocaleDateString('vi-VN'),
          contractValue: new Date(contract.startDate).toLocaleDateString('vi-VN'),
          severity: 'WARNING',
        });
      }
    }

    return {
      contract,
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
        `Chưa đến ngày nhận việc (${startDate.toLocaleDateString('vi-VN')}). Không thể yêu cầu bảo hành sự cố trước ngày tiếp nhận công việc.`,
      );
    }

    const warrantyEnd = new Date(startDate.getTime() + 30 * 24 * 60 * 60 * 1000);
    if (now > warrantyEnd) {
      throw new BadRequestException('Hợp đồng đã quá thời hạn bảo hành 30 ngày kể từ ngày bắt đầu nhận việc.');
    }

    const claimNumber = `WAR-${now.getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const compensationType = dto.compensationType || WarrantyCompensationType.CREDIT_REFUND;

    const claim = await this.prisma.$transaction(async (tx) => {
      // 1. Create WarrantyClaim in PENDING state
      const createdClaim = await tx.warrantyClaim.create({
        data: {
          claimNumber,
          contractId,
          recruiterUserId,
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
      throw new BadRequestException('Hồ sơ bảo hành đã được xử lý hoặc đóng, không thể gửi thêm phản hồi.');
    }

    if (claim.candidateResponse) {
      throw new BadRequestException('Bạn đã gửi văn bản giải trình đối chất cho hồ sơ này rồi. Không thể nộp lại nhiều lần.');
    }

    const updatedClaim = await this.prisma.$transaction(async (tx) => {
      const responsePayload = dto.evidenceUrl
        ? `${dto.feedback.trim()}\n\n[BẰNG CHỨNG ĐỐI CHẤT: ${dto.evidenceUrl}]`
        : dto.feedback.trim();

      const updated = await tx.warrantyClaim.update({
        where: { id: claim.id },
        data: {
          candidateResponse: responsePayload,
          candidateRespondedAt: new Date(),
        },
      });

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

      return updated;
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
  }) {
    const page = Math.max(1, Number(query?.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(query?.limit) || 20));
    const skip = (page - 1) * limit;

    const where: Prisma.WarrantyClaimWhereInput = {};

    if (query?.status) {
      where.status = query.status;
    }

    if (query?.search?.trim()) {
      const s = query.search.trim();
      where.OR = [
        { claimNumber: { contains: s, mode: 'insensitive' } },
        { contract: { contractNumber: { contains: s, mode: 'insensitive' } } },
        { contract: { jobTitle: { contains: s, mode: 'insensitive' } } },
        { contract: { application: { candidate: { fullName: { contains: s, mode: 'insensitive' } } } } },
        { company: { name: { contains: s, mode: 'insensitive' } } },
      ];
    }

    const [items, total, pendingCount, approvedCount, rejectedCount] = await Promise.all([
      this.prisma.warrantyClaim.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          contract: {
            select: {
              id: true,
              contractNumber: true,
              jobTitle: true,
              salary: true,
              currency: true,
              startDate: true,
              status: true,
              signingMethod: true,
              candidateSignedAt: true,
              employerSignedAt: true,
              pdfSha256Hash: true,
              application: {
                select: {
                  id: true,
                  candidate: {
                    select: {
                      id: true,
                      fullName: true,
                      email: true,
                      phone: true,
                      userId: true,
                    },
                  },
                },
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
            },
          },
        },
      }),
      this.prisma.warrantyClaim.count({ where }),
      this.prisma.warrantyClaim.count({ where: { status: WarrantyClaimStatus.PENDING } }),
      this.prisma.warrantyClaim.count({ where: { status: WarrantyClaimStatus.APPROVED } }),
      this.prisma.warrantyClaim.count({ where: { status: WarrantyClaimStatus.REJECTED } }),
    ]);

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      metrics: {
        pending: pendingCount,
        approved: approvedCount,
        rejected: rejectedCount,
      },
    };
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
      throw new BadRequestException('Chỉ có thể phê duyệt hồ sơ đang ở trạng thái Chờ xét duyệt (PENDING).');
    }

    const now = new Date();
    const contract = claim.contract;

    const result = await this.prisma.$transaction(async (tx) => {
      // 1. Double-check claim status atomically inside transaction to prevent race conditions
      const currentClaim = await tx.warrantyClaim.findUnique({
        where: { id: claimId },
      });
      if (!currentClaim || currentClaim.status !== WarrantyClaimStatus.PENDING) {
        throw new BadRequestException('Hồ sơ bảo hành không tồn tại hoặc đã được xử lý bởi một quản trị viên khác.');
      }

      // 2. Update claim to APPROVED
      const approvedClaim = await tx.warrantyClaim.update({
        where: { id: claimId },
        data: {
          status: WarrantyClaimStatus.APPROVED,
          creditRefunded: 1,
          daysExtended: 30,
          adminNote: dto.adminNote?.trim() || null,
          resolvedByUserId: adminUserId,
          resolvedAt: now,
        },
      });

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

      // 4. Compensate: Refund 1 CV Unlock credit (only on ACTIVE unexpired EMPLOYER entitlement) & extend job posting by 30 days
      const entitlement = await tx.packageEntitlement.findFirst({
        where: {
          userId: claim.recruiterUserId,
          status: 'ACTIVE',
          endsAt: { gt: now },
          package: { audience: 'EMPLOYER' },
        },
        orderBy: { createdAt: 'desc' },
      });

      if (entitlement) {
        await tx.packageEntitlement.update({
          where: { id: entitlement.id },
          data: {
            cvUnlockRemaining: { increment: 1 },
          },
        });

        await tx.packageUsageLog.create({
          data: {
            userId: claim.recruiterUserId,
            entitlementId: entitlement.id,
            featureCode: 'WARRANTY_REFUND',
            requestId: crypto.randomUUID(),
            refType: 'WARRANTY_CLAIM',
            refId: claim.id,
            status: 'REFUNDED',
          },
        });
      }

      // Extend job posting by 30 days (ensure at least 30 days from now if already expired) and reopen if QUOTA_REACHED
      const jobPosting = contract.application.job;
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
          note: `Quản trị viên (Admin) đã phê duyệt yêu cầu bảo hành (${claim.claimNumber}). Hệ thống đã bồi hoàn +1 CV Unlock Credit và gia hạn tin tuyển dụng 30 ngày. Ghi chú Admin: ${dto.adminNote || 'Hồ sơ hợp lệ'}`,
          snapshot: {
            claimId: claim.id,
            claimNumber: claim.claimNumber,
            adminNote: dto.adminNote || null,
            creditRefunded: 1,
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

      return approvedClaim;
    });

    // 6. Notifications
    try {
      await this.notificationsService.createNotification({
        recipientUserId: claim.recruiterUserId,
        applicationId: contract.application.id,
        title: `Bảo hành tuyển dụng được PHÊ DUYỆT (${claim.claimNumber})`,
        message: `Ban Quản trị đã duyệt bồi hoàn bảo hành cho vị trí "${contract.jobTitle}". Tài khoản của bạn đã được cộng +1 CV Unlock Credit và tin tuyển dụng được gia hạn thêm 30 ngày.`,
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
      throw new BadRequestException('Chỉ có thể từ chối hồ sơ đang ở trạng thái Chờ xét duyệt (PENDING).');
    }

    const now = new Date();
    const contract = claim.contract;
    const adminNote = dto.adminNote?.trim() || 'Hồ sơ bảo hành không đáp ứng điều kiện hoặc bằng chứng không hợp lệ theo quy chế sàn.';

    const rejectedClaim = await this.prisma.$transaction(async (tx) => {
      const currentClaim = await tx.warrantyClaim.findUnique({
        where: { id: claimId },
      });
      if (!currentClaim || currentClaim.status !== WarrantyClaimStatus.PENDING) {
        throw new BadRequestException('Hồ sơ bảo hành không tồn tại hoặc đã được xử lý bởi một quản trị viên khác.');
      }

      const updated = await tx.warrantyClaim.update({
        where: { id: claimId },
        data: {
          status: WarrantyClaimStatus.REJECTED,
          adminNote,
          resolvedByUserId: adminUserId,
          resolvedAt: now,
        },
      });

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

      return updated;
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

