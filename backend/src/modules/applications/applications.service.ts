import { ContractRetentionService } from '../contracts/contract-retention.service';
import { applyLiveProcessSchedule } from '../interviews/round-schedule.util';
import { SupabaseStorageService } from '../../infrastructure/supabase/supabase-storage.service';
import { APPLICATION_STAGE_LABELS } from './application-stage-labels';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  AiInterviewStatus,
  ApplicationProcessingStatus,
  ApplicationStage,
  ContractStatus,
  InterviewStatus,
  JobStatus,
  NotificationType,
  InterviewProcessStatus,
  InterviewRoundStatus,
  OfferStatus,
  Prisma,
  ResumeParsingStatus,
} from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CreateApplicationDto } from './dto/create-application.dto';
import { ApplicationEvaluationService } from './application-evaluation.service';
import { ApplicationAccessService } from './application-access.service';
import {
  allowedApplicationTransitions,
  applicationTransitionRequiresNote,
  canTransitionApplication,
  hrDecisionForStage,
} from './application-stage-machine';
import {
  ApplicationSortBy,
  QueryRecruiterApplicationsDto,
  SortOrder,
} from './dto/query-recruiter-applications.dto';
import { QueryMyApplicationsDto } from './dto/query-my-applications.dto';
import { UpdateApplicationStageDto } from './dto/update-application-stage.dto';
import {
  ApplicationProfileSnapshot,
  toPrismaJson,
} from './application-evaluation.snapshot';
import { EntitlementsService } from '../billing/entitlements.service';
import { PackageAudience } from '@prisma/client';
import { EvaluationPayloadBuilderService } from '../evaluation/evaluation-payload.builder.service';
import {
  evaluationCandidateInclude,
  evaluationJobInclude,
  evaluationResumeSelect,
} from '../evaluation/evaluation-payload.builder';

const candidateProfileInclude = evaluationCandidateInclude;
const jobEvaluationInclude = evaluationJobInclude;
const resumeSnapshotSelect = evaluationResumeSelect;

const latestAiResultSelect = {
  id: true,
  version: true,
  overallScore: true,
  matchLevel: true,
  skillScore: true,
  experienceScore: true,
  educationScore: true,
  projectScore: true,
  matchedSkills: true,
  missingSkills: true,
  missingRequiredSkills: true,
  strengths: true,
  gaps: true,
  weaknesses: true,
  evidence: true,
  confidenceScore: true,
  reasoningSummary: true,
  inputSnapshot: true,
  modelVersion: true,
  candidateExperienceLevel: true,
  requiredExperienceLevel: true,
  totalExperienceYears: true,
  levelFitScore: true,
  levelGap: true,
  levelEligible: true,
  levelConfidence: true,
  levelEvidence: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.AiMatchingResultSelect;

const recruiterApplicationListSelect = {
  id: true,
  currentStage: true,
  hrDecision: true,
  processingStatus: true,
  appliedAt: true,
  updatedAt: true,
  job: {
    select: { id: true, jobCode: true, title: true },
  },
  candidate: {
    select: {
      id: true,
      desiredTitle: true,
      user: {
        select: {
          fullName: true,
          email: true,
          avatarUrl: true,
        },
      },
    },
  },
  aiMatchingResults: {
    orderBy: { version: 'desc' as const },
    take: 1,
    select: {
      overallScore: true,
      matchLevel: true,
      confidenceScore: true,
      version: true,
    },
  },
} satisfies Prisma.ApplicationSelect;

type RecruiterApplicationListRecord = Prisma.ApplicationGetPayload<{
  select: typeof recruiterApplicationListSelect;
}>;

type CandidateForApplication = Prisma.CandidateProfileGetPayload<{
  include: typeof candidateProfileInclude;
}>;
type JobForApplication = Prisma.JobPostingGetPayload<{
  include: typeof jobEvaluationInclude;
}>;
type ResumeForApplication = Prisma.ResumeGetPayload<{
  select: typeof resumeSnapshotSelect;
}>;

@Injectable()
export class ApplicationsService {
  private readonly logger = new Logger(ApplicationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly evaluationService: ApplicationEvaluationService,
    private readonly accessService: ApplicationAccessService,
    private readonly entitlements: EntitlementsService,
    private readonly payloadBuilder: EvaluationPayloadBuilderService,
    private readonly notificationsService?: NotificationsService,
    private readonly contractRetention: ContractRetentionService = new ContractRetentionService(),
    private readonly storage?: SupabaseStorageService,
  ) {}

  /** Signed, short-lived link to the CV file the candidate submitted with this application. */
  async getApplicationResumeFile(
    userId: string,
    applicationId: string,
    mode: 'download' | 'preview' = 'download',
  ) {
    if (!this.storage) {
      throw new BadRequestException('Dịch vụ lưu trữ tệp chưa sẵn sàng.');
    }
    const scope = await this.accessService.recruiterApplicationWhere(userId);
    const application = await this.prisma.application.findFirst({
      where: { AND: [scope, { id: applicationId }] },
      select: {
        resume: {
          select: {
            objectPath: true,
            storageBucket: true,
            originalFileName: true,
            mimeType: true,
          },
        },
      },
    });
    if (!application) {
      throw new NotFoundException(
        'Đơn ứng tuyển không tồn tại hoặc bạn không có quyền truy cập.',
      );
    }
    const resume = application.resume;
    if (!resume?.objectPath) {
      throw new NotFoundException('Đơn này không có tệp CV gốc.');
    }
    if (mode === 'preview' && resume.mimeType !== 'application/pdf') {
      throw new BadRequestException('CV này chỉ hỗ trợ tải bản gốc.');
    }
    const expiresIn = 60;
    const { signedUrl } = await this.storage.createSignedDownloadUrl(
      resume.objectPath,
      expiresIn,
      {
        bucket: resume.storageBucket,
        ...(mode === 'download'
          ? { download: resume.originalFileName.replace(/[\r\n/\\]/g, '_') }
          : {}),
      },
    );
    return {
      url: signedUrl,
      expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString(),
      fileName: resume.originalFileName,
      mimeType: resume.mimeType,
    };
  }

  async applyForJob(
    userId: string,
    createApplicationDto: CreateApplicationDto,
    now = new Date(),
    talentInvitationId?: string,
  ) {
    const candidateProfile = await this.prisma.candidateProfile.findUnique({
      where: { userId },
      include: candidateProfileInclude,
    });
    if (!candidateProfile) {
      throw new NotFoundException('Candidate profile not found.');
    }

    if (candidateProfile.suspendedUntil && candidateProfile.suspendedUntil > now) {
      const formattedDate = new Date(candidateProfile.suspendedUntil).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
      throw new ForbiddenException(
        `Tài khoản ứng viên đang trong thời gian chấp hành chế tài tạm dừng ứng tuyển (đến ngày ${formattedDate}) do vi phạm cam kết hợp đồng hoặc phán quyết tranh chấp.`,
      );
    }

    // Reopening a submitted application must not depend on a new CV, the
    // current job state, or the quota for creating another application.
    const invitedApplication = talentInvitationId
      ? await this.prisma.application.findUnique({
          where: {
            jobId_candidateId: {
              jobId: createApplicationDto.jobId,
              candidateId: candidateProfile.id,
            },
          },
          select: { id: true },
        })
      : null;
    if (talentInvitationId && invitedApplication) {
      return this.reuseTalentInvitationApplication(
        talentInvitationId,
        candidateProfile.id,
        createApplicationDto.jobId,
        invitedApplication.id,
        now,
      );
    }

    // The candidate applies with their profile. Uploading a CV only fills the
    // profile in; a CV is attached to the application when one is available.
    if (!this.hasApplicableProfile(candidateProfile)) {
      throw new BadRequestException(
        'Vui lòng hoàn thiện hồ sơ (kỹ năng, kinh nghiệm, học vấn hoặc dự án) trước khi ứng tuyển.',
      );
    }

    // An explicitly chosen CV must be valid. Without one, the primary CV is
    // attached only if it is ready; otherwise the profile goes alone.
    let resume: ResumeForApplication | null = null;
    if (createApplicationDto.resumeId) {
      // Scope the lookup by candidateId so another candidate's resume UUID can
      // never be attached to this application.
      resume = await this.prisma.resume.findFirst({
        where: {
          id: createApplicationDto.resumeId,
          candidateId: candidateProfile.id,
        },
        select: resumeSnapshotSelect,
      });
      if (!resume) {
        throw new BadRequestException(
          'The selected resume is unavailable for this candidate.',
        );
      }
      if (resume.parsingStatus !== ResumeParsingStatus.PARSED) {
        throw new BadRequestException(
          'The selected resume must finish processing before you can apply.',
        );
      }
    } else if (candidateProfile.primaryResumeId) {
      resume = await this.prisma.resume.findFirst({
        where: {
          id: candidateProfile.primaryResumeId,
          candidateId: candidateProfile.id,
          parsingStatus: ResumeParsingStatus.PARSED,
        },
        select: resumeSnapshotSelect,
      });
    }

    const existingApplication = talentInvitationId
      ? null
      : await this.prisma.application.findUnique({
          where: {
            jobId_candidateId: {
              jobId: createApplicationDto.jobId,
              candidateId: candidateProfile.id,
            },
          },
          select: { id: true },
        });
    if (existingApplication && !talentInvitationId) {
      throw new ConflictException('You have already applied for this job.');
    }

    const job = await this.prisma.jobPosting.findFirst({
      where: {
        id: createApplicationDto.jobId,
        status: JobStatus.PUBLISHED,
        OR: [{ expiryDate: null }, { expiryDate: { gt: now } }],
      },
      include: {
        ...jobEvaluationInclude,
        recruiter: { select: { userId: true } },
      },
    });
    if (!job) {
      // A direct application may have filled/closed the job after the first
      // lookup. Prefer its existing application over a misleading 404.
      if (talentInvitationId) {
        const existing = await this.prisma.application.findUnique({
          where: {
            jobId_candidateId: {
              jobId: createApplicationDto.jobId,
              candidateId: candidateProfile.id,
            },
          },
          select: { id: true },
        });
        if (existing)
          return this.reuseTalentInvitationApplication(
            talentInvitationId,
            candidateProfile.id,
            createApplicationDto.jobId,
            existing.id,
            now,
          );
      }
      throw new NotFoundException(
        'Job posting is not published or is no longer accepting applications.',
      );
    }

    const trimmedProofUrl = createApplicationDto.proofUrl?.trim() || null;
    const trimmedCoverNote = createApplicationDto.coverNote?.trim() || null;
    if (
      (job as { requiresProofOfWork?: boolean }).requiresProofOfWork &&
      !trimmedProofUrl
    ) {
      throw new BadRequestException(
        'Vị trí này yêu cầu đính kèm liên kết Bằng chứng năng lực (Proof of Work).',
      );
    }

    const applicantCap = await this.entitlements.getApplicantCapForJobOwner(
      job.recruiter.userId,
    );

    // The whole profile is the application. A new CV upload already replaces
    // the rows extracted from the previous one, so nothing needs scoping.
    const baseProfileSnapshot = this.buildProfileSnapshot(
      candidateProfile,
      resume,
      job,
      now,
    );
    const profileSnapshot: ApplicationProfileSnapshot =
      trimmedProofUrl || trimmedCoverNote
        ? {
            ...baseProfileSnapshot,
            proofUrl: trimmedProofUrl,
            coverNote: trimmedCoverNote,
            applicationMeta: {
              proofUrl: trimmedProofUrl,
              coverNote: trimmedCoverNote,
            },
          }
        : baseProfileSnapshot;

    let application: { id: string; reused?: boolean };
    try {
      const executeTx = this.prisma.$transaction
        ? (fn: any) => this.prisma.$transaction(fn)
        : async (fn: any) => fn(this.prisma);

      application = await executeTx(async (tx: any) => {
        // Follow sending's candidate -> job -> invitation lock order. The
        // candidate key-share also avoids a later FK check waiting on a sender
        // that is itself waiting for this job lock.
        if (tx.$queryRaw) {
          await tx.$queryRaw`SELECT id FROM candidate_profiles WHERE id = ${candidateProfile.id} FOR KEY SHARE`;
          await tx.$queryRaw`SELECT id FROM job_postings WHERE id = ${job.id} FOR UPDATE`;
        }
        let invitation: { recruiterUserId: string } | null = null;
        if (talentInvitationId) {
          const claimed = await tx.talentInvitation.updateMany({
            where: {
              id: talentInvitationId,
              candidateId: candidateProfile.id,
              jobId: job.id,
              status: 'PENDING',
              expiresAt: { gt: now },
            },
            data: { status: 'ACCEPTED', respondedAt: now },
          });
          const current = await tx.talentInvitation.findFirst({
            where: {
              id: talentInvitationId,
              candidateId: candidateProfile.id,
              jobId: job.id,
            },
          });
          if (claimed.count !== 1) {
            if (current?.status === 'ACCEPTED' && current.applicationId) {
              return { id: current.applicationId, reused: true };
            }
            throw new ConflictException(
              'Lời mời đã hết hạn, bị thu hồi hoặc đã được phản hồi.',
            );
          }
          invitation = current;
        }

        // Recheck after taking the job lock: a direct application may already
        // exist even if this job was closed while acceptance waited.
        const alreadyApplied = talentInvitationId
          ? await tx.application.findUnique({
              where: {
                jobId_candidateId: {
                  jobId: job.id,
                  candidateId: candidateProfile.id,
                },
              },
              select: { id: true },
            })
          : null;

        // Lock the job for both direct applications and invitations. Counting
        // applicants without this lock can oversubscribe a capped job.
        if (tx.$queryRaw && !alreadyApplied) {
          const currentJob = await tx.jobPosting.findFirst({
            where: {
              id: job.id,
              status: JobStatus.PUBLISHED,
              OR: [{ expiryDate: null }, { expiryDate: { gt: now } }],
            },
          });
          if (!currentJob)
            throw new NotFoundException('Tin tuyển dụng không còn nhận hồ sơ.');
          if (
            currentJob.autoCloseOnQuota &&
            (await tx.application.count({
              where: { jobId: job.id, currentStage: ApplicationStage.HIRED },
            })) >= currentJob.targetHires
          ) {
            throw new ForbiddenException(
              'Tin tuyển dụng đã tuyển đủ chỉ tiêu.',
            );
          }
        }

        // A direct application may have arrived while acceptance was waiting
        // for the job lock. Link it instead of creating/dispatching another one.
        if (applicantCap != null && !alreadyApplied) {
          const currentApplicants = await tx.application.count({
            where: { jobId: job.id },
          });
          if (currentApplicants >= applicantCap) {
            throw new ForbiddenException(
              `Tin tuyển dụng đã đạt giới hạn ${applicantCap} ứng viên và tạm ẩn với ứng viên.`,
            );
          }
        }

        const created =
          alreadyApplied ??
          (await tx.application.create({
            data: {
              jobId: job.id,
              candidateId: candidateProfile.id,
              resumeId: resume?.id ?? null,
              source: talentInvitationId
                ? 'TALENT_POOL_INVITE'
                : 'DIRECT_APPLY',
              currentStage: ApplicationStage.RECEIVED,
              processingStatus: ApplicationProcessingStatus.QUEUED,
              profileSnapshot: toPrismaJson(profileSnapshot),
            },
            select: { id: true },
          }));
        if (trimmedProofUrl && tx.candidateProof) {
          const existingProof = await tx.candidateProof.findFirst({
            where: {
              candidateId: candidateProfile.id,
              url: trimmedProofUrl,
            },
            select: { id: true },
          });
          if (!existingProof) {
            await tx.candidateProof.create({
              data: {
                candidateId: candidateProfile.id,
                proofType:
                  (job as { proofOfWorkType?: string | null }).proofOfWorkType ??
                  'PORTFOLIO',
                title: `Bằng chứng năng lực - ${job.title}`,
                url: trimmedProofUrl,
                description: trimmedCoverNote,
              },
            });
          }
        }
        if (talentInvitationId && invitation) {
          await tx.talentInvitation.update({
            where: { id: talentInvitationId },
            data: { applicationId: created.id },
          });
          if (this.notificationsService)
            await this.notificationsService.createNotificationOnce(
              tx,
              `talent-invitation:${talentInvitationId}:ACCEPTED`,
              {
                recipientUserId: invitation.recruiterUserId,
                applicationId: created.id,
                type: NotificationType.SYSTEM_ALERT,
                title: `Ứng viên đã nhận lời mời: ${job.title}`,
                message: `${candidateProfile.fullName} đã xác nhận ứng tuyển. Bạn có thể xem hồ sơ trong quy trình tuyển dụng.`,
                payload: {
                  talentInvitationId,
                  applicationId: created.id,
                  jobId: job.id,
                  href: '/recruiter/talent-invitations',
                },
              },
            );
        }
        return { ...created, reused: !!alreadyApplied };
      });
    } catch (error) {
      // The unique constraint is the final authority under concurrent POSTs;
      // the earlier lookup only provides a fast, friendly path.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('You have already applied for this job.');
      }
      if (error instanceof ForbiddenException) {
        await this.entitlements.hideJobIfApplicantCapReached(
          job.id,
          job.recruiter.userId,
        );
      }
      throw error;
    }

    if (application.reused)
      return {
        applicationId: application.id,
        reused: true,
        message: 'Hồ sơ ứng tuyển đã tồn tại.',
      };

    let published = false;
    try {
      published = await this.evaluationService.dispatchNewApplication(
        application.id,
        now,
      );
    } catch (error) {
      this.logger.error(
        `Could not dispatch evaluation for application ${application.id}: ${this.errorMessage(error)}`,
      );
      await this.evaluationService.markForRetry(
        application.id,
        'Evaluation dispatch failed and will be retried.',
        0,
        now,
      );
    }

    const capped = await this.entitlements.hideJobIfApplicantCapReached(
      job.id,
      job.recruiter.userId,
    );

    if (
      !talentInvitationId &&
      this.notificationsService &&
      job.recruiter?.userId
    ) {
      await this.notificationsService.createNotification({
        recipientUserId: job.recruiter.userId,
        applicationId: application.id,
        type: NotificationType.APPLICATION_STATUS_CHANGED,
        title: `Hồ sơ ứng tuyển mới: ${job.title}`,
        message: `${candidateProfile.fullName} vừa ứng tuyển vào vị trí "${job.title}".`,
        payload: {
          applicationId: application.id,
          candidateId: candidateProfile.id,
          candidateName: candidateProfile.fullName,
          jobId: job.id,
          jobTitle: job.title,
        },
      });
    }

    return {
      message: published
        ? 'Ứng tuyển thành công. Đang phân tích hồ sơ...'
        : 'Ứng tuyển thành công. Đánh giá AI đã được lên lịch thử lại.',
      applicationId: application.id,
      evaluationStatus: published ? 'QUEUED' : 'RETRY_SCHEDULED',
      ...(capped ? { jobHiddenDueToApplicantCap: true as const } : {}),
    };
  }

  private async reuseTalentInvitationApplication(
    invitationId: string,
    candidateId: string,
    jobId: string,
    applicationId: string,
    now: Date,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const invitation = await tx.talentInvitation.findFirst({
        where: { id: invitationId, candidateId, jobId },
      });
      if (!invitation)
        throw new NotFoundException('Không tìm thấy lời mời của hồ sơ này.');
      if (invitation.status === 'ACCEPTED' && invitation.applicationId) {
        return {
          applicationId: invitation.applicationId,
          reused: true as const,
          message: 'Hồ sơ ứng tuyển đã tồn tại.',
        };
      }
      if (invitation.status !== 'PENDING' || invitation.expiresAt <= now) {
        throw new ConflictException(
          'Lời mời đã hết hạn, bị thu hồi hoặc đã được phản hồi.',
        );
      }
      const changed = await tx.talentInvitation.updateMany({
        where: {
          id: invitationId,
          candidateId,
          jobId,
          status: 'PENDING',
          expiresAt: { gt: now },
        },
        data: { status: 'ACCEPTED', respondedAt: now, applicationId },
      });
      if (changed.count !== 1) {
        const current = await tx.talentInvitation.findFirst({
          where: { id: invitationId, candidateId, jobId },
        });
        if (current?.status === 'ACCEPTED' && current.applicationId) {
          return {
            applicationId: current.applicationId,
            reused: true as const,
            message: 'Hồ sơ ứng tuyển đã tồn tại.',
          };
        }
        throw new ConflictException(
          'Lời mời đã được xử lý. Vui lòng làm mới danh sách.',
        );
      }
      if (this.notificationsService)
        await this.notificationsService.createNotificationOnce(
          tx,
          `talent-invitation:${invitationId}:ACCEPTED`,
          {
            recipientUserId: invitation.recruiterUserId,
            applicationId,
            type: NotificationType.SYSTEM_ALERT,
            title: 'Lời mời đã được liên kết với hồ sơ ứng tuyển',
            message:
              'Ứng viên đã có hồ sơ ứng tuyển cho tin này. Hồ sơ và CV đã gửi được giữ nguyên.',
            payload: {
              talentInvitationId: invitationId,
              applicationId,
              jobId,
              href: '/recruiter/talent-invitations',
            },
          },
        );
      return {
        applicationId,
        reused: true as const,
        message: 'Hồ sơ ứng tuyển đã tồn tại.',
      };
    });
  }

  async findAllForRecruiter(
    userId: string,
    query: QueryRecruiterApplicationsDto,
  ) {
    const entitlement = await this.entitlements.getEffectiveEntitlement(
      userId,
      PackageAudience.EMPLOYER,
    );
    const wantsAdvancedFilters =
      query.minScore !== undefined || query.maxScore !== undefined;
    const wantsAiSort = query.sortBy === ApplicationSortBy.AI_SCORE;

    if (wantsAdvancedFilters && !entitlement.advancedFilters) {
      throw new ForbiddenException(
        'Bộ lọc ứng viên nâng cao (điểm AI) yêu cầu gói HR Pro hoặc Premium.',
      );
    }
    if (wantsAiSort && !entitlement.aiRanking) {
      throw new ForbiddenException(
        'Xếp hạng CV theo AI yêu cầu gói HR Pro hoặc Premium.',
      );
    }

    // Free plan: chronological list only (still can view applicants).
    const effectiveQuery: QueryRecruiterApplicationsDto = !entitlement.aiRanking
      ? {
          ...query,
          sortBy: ApplicationSortBy.APPLIED_AT,
          minScore: undefined,
          maxScore: undefined,
        }
      : query;

    if (
      effectiveQuery.minScore !== undefined &&
      effectiveQuery.maxScore !== undefined &&
      effectiveQuery.minScore > effectiveQuery.maxScore
    ) {
      throw new BadRequestException(
        'minScore must be less than or equal to maxScore.',
      );
    }

    const scope = await this.accessService.recruiterApplicationWhere(userId);
    const where: Prisma.ApplicationWhereInput = {
      AND: [
        scope,
        effectiveQuery.jobId ? { jobId: effectiveQuery.jobId } : {},
        effectiveQuery.stage ? { currentStage: effectiveQuery.stage } : {},
        effectiveQuery.hrDecision
          ? { hrDecision: effectiveQuery.hrDecision }
          : {},
        effectiveQuery.processingStatus
          ? { processingStatus: effectiveQuery.processingStatus }
          : {},
        effectiveQuery.search?.trim()
          ? {
              candidate: {
                user: {
                  OR: [
                    {
                      fullName: {
                        contains: effectiveQuery.search.trim(),
                        mode: 'insensitive',
                      },
                    },
                    {
                      email: {
                        contains: effectiveQuery.search.trim(),
                        mode: 'insensitive',
                      },
                    },
                  ],
                },
              },
            }
          : {},
      ],
    };

    const hasScoreFilter =
      effectiveQuery.minScore !== undefined ||
      effectiveQuery.maxScore !== undefined;

    if (hasScoreFilter) {
      where.aiMatchingResults = {
        some: {
          ...(effectiveQuery.minScore !== undefined
            ? { overallScore: { gte: effectiveQuery.minScore } }
            : {}),
          ...(effectiveQuery.maxScore !== undefined
            ? { overallScore: { lte: effectiveQuery.maxScore } }
            : {}),
        },
      };
    }

    const isScoreSort = effectiveQuery.sortBy === ApplicationSortBy.AI_SCORE;

    if (!isScoreSort) {
      const sortDirection =
        effectiveQuery.sortOrder === SortOrder.ASC ? 'asc' : 'desc';
      const orderBy =
        effectiveQuery.sortBy === ApplicationSortBy.UPDATED_AT
          ? { updatedAt: sortDirection as Prisma.SortOrder }
          : { appliedAt: sortDirection as Prisma.SortOrder };

      const [total, pageRows] = await Promise.all([
        this.prisma.application.count({ where }),
        this.prisma.application.findMany({
          where,
          select: recruiterApplicationListSelect,
          orderBy,
          skip: (effectiveQuery.page - 1) * effectiveQuery.limit,
          take: effectiveQuery.limit,
        }),
      ]);

      return {
        data: pageRows.map((row) =>
          this.toRecruiterListItem(row, entitlement.aiRanking),
        ),
        meta: {
          total,
          page: effectiveQuery.page,
          limit: effectiveQuery.limit,
          totalPages: Math.ceil(total / effectiveQuery.limit),
          features: {
            aiRanking: entitlement.aiRanking,
            advancedFilters: entitlement.advancedFilters,
            packageCode: entitlement.packageCode,
          },
        },
      };
    }

    const rows = await this.prisma.application.findMany({
      where,
      select: recruiterApplicationListSelect,
    });

    const filtered = rows.filter((row) => {
      const score = this.latestScore(row);
      if (
        effectiveQuery.minScore !== undefined &&
        (score ?? -1) < effectiveQuery.minScore
      ) {
        return false;
      }
      if (
        effectiveQuery.maxScore !== undefined &&
        (score ?? 101) > effectiveQuery.maxScore
      ) {
        return false;
      }
      return true;
    });

    filtered.sort((left, right) =>
      this.compareApplicationRows(
        left,
        right,
        effectiveQuery.sortBy,
        effectiveQuery.sortOrder,
      ),
    );

    const total = filtered.length;
    const start = (effectiveQuery.page - 1) * effectiveQuery.limit;
    const pageRows = filtered.slice(start, start + effectiveQuery.limit);

    return {
      data: pageRows.map((row) =>
        this.toRecruiterListItem(row, entitlement.aiRanking),
      ),
      meta: {
        total,
        page: effectiveQuery.page,
        limit: effectiveQuery.limit,
        totalPages: Math.ceil(total / effectiveQuery.limit),
        features: {
          aiRanking: entitlement.aiRanking,
          advancedFilters: entitlement.advancedFilters,
          packageCode: entitlement.packageCode,
        },
      },
    };
  }

  async findOneForRecruiter(userId: string, applicationId: string) {
    const scope = await this.accessService.recruiterApplicationWhere(userId);
    const application = await this.prisma.application.findFirst({
      where: { AND: [scope, { id: applicationId }] },
      select: {
        id: true,
        currentStage: true,
        hrDecision: true,
        hrNotes: true,
        processingStatus: true,
        evaluationError: true,
        profileSnapshot: true,
        appliedAt: true,
        updatedAt: true,
        job: {
          select: {
            id: true,
            jobCode: true,
            title: true,
            location: true,
            requiredExperienceYears: true,
            levelRequirementMode: true,
            skillWeight: true,
            experienceWeight: true,
            educationWeight: true,
            otherWeight: true,
            autoRejectThreshold: true,
            rejectOnMissingMandatory: true,
            jobCertificates: true,
            jobLanguages: true,
          },
        },
        candidate: {
          select: {
            id: true,
            fullName: true,
            email: true,
            phone: true,
            desiredTitle: true,
            professionalSummary: true,
            expectedMinSalary: true,
            expectedMaxSalary: true,
            preferredModel: true,
            user: {
              select: {
                fullName: true,
                email: true,
                phone: true,
                avatarUrl: true,
              },
            },
            workExperiences: {
              orderBy: { startDate: 'desc' },
            },
            educations: {
              orderBy: { startDate: 'desc' },
            },
            projects: true,
            certificates: true,
            candidateSkills: {
              include: {
                skill: true,
              },
            },
          },
        },
        aiMatchingResults: {
          orderBy: { version: 'desc' },
          take: 1,
          select: latestAiResultSelect,
        },
        interviews: {
          orderBy: { scheduledAt: 'desc' },
          select: {
            id: true,
            roundId: true,
            round: {
              select: {
                id: true,
                order: true,
                title: true,
                status: true,
                resultScore: true,
              },
            },
            title: true,
            type: true,
            status: true,
            scheduledAt: true,
            durationMinutes: true,
            locationOrLink: true,
            interviewerNotes: true,
            score: true,
            createdAt: true,
            updatedAt: true,
          },
        },
        interviewProcess: {
          select: {
            id: true,
            status: true,
            currentRoundOrder: true,
            rounds: {
              orderBy: { order: 'asc' },
              select: {
                id: true,
                order: true,
                title: true,
                status: true,
                conductedBy: true,
                mode: true,
                scheduledAt: true,
                resultScore: true,
                decisionNote: true,
                interviews: {
                  orderBy: { createdAt: 'desc' },
                },
                aiInterviewSessions: {
                  orderBy: { createdAt: 'desc' },
                },
              },
            },
          },
        },
        offer: true,
        statusHistories: {
          orderBy: { createdAt: 'desc' },
          take: 20,
          select: {
            id: true,
            previousStage: true,
            newStage: true,
            changedByUserId: true,
            note: true,
            createdAt: true,
          },
        },
      },
    });

    if (!application) {
      throw new NotFoundException('Application not found.');
    }

    let canViewAiRanking = true;
    const entitlementsAny = this.entitlements as unknown as {
      canUseAiRanking?: (u: string) => Promise<boolean>;
      getEffectiveEntitlement?: (
        u: string,
        audience: PackageAudience,
      ) => Promise<{ aiRanking?: boolean } | undefined>;
    };
    if (typeof entitlementsAny?.canUseAiRanking === 'function') {
      canViewAiRanking = await entitlementsAny.canUseAiRanking(userId);
    } else if (typeof entitlementsAny?.getEffectiveEntitlement === 'function') {
      const entitlement = await entitlementsAny.getEffectiveEntitlement(
        userId,
        PackageAudience.EMPLOYER,
      );
      if (entitlement && typeof entitlement.aiRanking === 'boolean') {
        canViewAiRanking = entitlement.aiRanking;
      }
    }

    const latestAiResult = canViewAiRanking
      ? (application.aiMatchingResults[0] ?? null)
      : null;
    return {
      id: application.id,
      job: {
        ...this.serializeJob(application.job),
        certificates: (application.job.jobCertificates ?? []).map((certificate) => ({
          id: certificate.id,
          name: certificate.certificateName,
          certificateName: certificate.certificateName,
          requirementType: certificate.requirementType,
        })),
        languages: (application.job.jobLanguages ?? []).map((lang) => ({
          id: lang.id,
          language: lang.language,
          proficiency: lang.proficiency,
          requirementType: lang.requirementType,
        })),
      },
      candidate: {
        id: application.candidate.id,
        fullName:
          application.candidate.fullName ||
          application.candidate.user?.fullName,
        email: application.candidate.email || application.candidate.user?.email,
        phone: application.candidate.phone || application.candidate.user?.phone,
        avatarUrl: application.candidate.user?.avatarUrl,
        desiredTitle: application.candidate.desiredTitle,
        professionalSummary: application.candidate.professionalSummary,
        expectedMinSalary: application.candidate.expectedMinSalary,
        expectedMaxSalary: application.candidate.expectedMaxSalary,
        preferredModel: application.candidate.preferredModel,
        workExperiences: application.candidate.workExperiences || [],
        educations: application.candidate.educations || [],
        projects: application.candidate.projects || [],
        certificates: application.candidate.certificates || [],
        candidateSkills: application.candidate.candidateSkills || [],
      },
      currentStage: application.currentStage,
      hrDecision: application.hrDecision,
      hrNotes: application.hrNotes,
      processingStatus: application.processingStatus,
      evaluationError: application.evaluationError,
      profileSnapshot: application.profileSnapshot,
      latestAiResult: latestAiResult
        ? this.serializeAiResult(latestAiResult)
        : null,
      interviews: application.interviews.map((i) => ({
        ...i,
        score: i.score !== null ? Number(i.score) : null,
      })),
      interviewProcess: application.interviewProcess
        ? applyLiveProcessSchedule(application.interviewProcess)
        : application.interviewProcess,
      offer: application.offer,
      statusHistories: application.statusHistories,
      appliedAt: application.appliedAt,
      updatedAt: application.updatedAt,
      allowedTransitions: allowedApplicationTransitions(
        application.currentStage,
      ),
    };
  }

  async updateStage(
    userId: string,
    applicationId: string,
    dto: UpdateApplicationStageDto,
  ) {
    const scope = await this.accessService.recruiterApplicationWhere(userId);
    const application = await this.prisma.application.findFirst({
      where: { AND: [scope, { id: applicationId }] },
      select: {
        id: true,
        currentStage: true,
        hrNotes: true,
        candidate: { select: { userId: true } },
        job: { select: { title: true } },
      },
    });

    if (!application) {
      throw new NotFoundException('Application not found.');
    }
    if (application.currentStage !== dto.expectedStage) {
      throw new ConflictException(
        `Application stage changed from ${dto.expectedStage} to ${application.currentStage}.`,
      );
    }
    if (dto.targetStage === dto.expectedStage) {
      throw new ConflictException(
        'Application is already in the target stage.',
      );
    }
    if (!canTransitionApplication(dto.expectedStage, dto.targetStage)) {
      throw new UnprocessableEntityException(
        `Transition from ${dto.expectedStage} to ${dto.targetStage} is not allowed.`,
      );
    }

    if (dto.targetStage === ApplicationStage.OFFERED) {
      throw new BadRequestException(
        'Để chuyển sang giai đoạn Đề nghị (OFFERED), vui lòng phát hành Thư mời nhận việc (Offer) chính thức.',
      );
    }
    if (dto.targetStage === ApplicationStage.HIRED) {
      throw new BadRequestException(
        'Giai đoạn Đã tuyển dụng (HIRED) được xác nhận tự động khi hoàn tất ký kết Hợp đồng lao động.',
      );
    }

    const note = dto.note?.trim() || null;
    if (
      applicationTransitionRequiresNote(dto.expectedStage, dto.targetStage) &&
      !note
    ) {
      throw new BadRequestException('A note is required for this transition.');
    }

    const hrNotes =
      dto.hrNotes === undefined
        ? application.hrNotes
        : dto.hrNotes.trim() || null;
    const hrDecision = hrDecisionForStage(dto.targetStage);

    const result = await this.prisma.$transaction(async (prisma) => {
      if (dto.expectedStage === ApplicationStage.OFFERED) {
        await this.assertNoSignedContract(prisma, applicationId);
      }
      const updated = await prisma.application.updateMany({
        where: {
          id: applicationId,
          currentStage: dto.expectedStage,
        },
        data: {
          currentStage: dto.targetStage,
          hrDecision,
          hrNotes,
        },
      });

      if (updated.count !== 1) {
        throw new ConflictException(
          'Application was updated by another recruiter. Refresh and try again.',
        );
      }

      if (
        dto.targetStage === ApplicationStage.REJECTED ||
        dto.targetStage === ApplicationStage.WITHDRAWN
      ) {
        await prisma.interviewProcess.updateMany({
          where: {
            applicationId,
            status: {
              in: [InterviewProcessStatus.DRAFT, InterviewProcessStatus.ACTIVE],
            },
          },
          data: {
            status: InterviewProcessStatus.CANCELLED,
            currentRoundOrder: null,
            completedAt: new Date(),
          },
        });
        await prisma.interviewRound.updateMany({
          where: {
            process: { applicationId },
            status: {
              in: [
                InterviewRoundStatus.DRAFT,
                InterviewRoundStatus.READY,
                InterviewRoundStatus.SCHEDULED,
                InterviewRoundStatus.IN_PROGRESS,
                InterviewRoundStatus.AWAITING_REVIEW,
              ],
            },
          },
          data: { status: InterviewRoundStatus.CANCELLED },
        });
        await prisma.interview.updateMany({
          where: {
            applicationId,
            status: {
              in: [
                InterviewStatus.SCHEDULED,
                InterviewStatus.IN_PROGRESS,
                InterviewStatus.RESCHEDULED,
              ],
            },
          },
          data: { status: InterviewStatus.CANCELLED },
        });
        await prisma.aiInterviewSession.updateMany({
          where: {
            applicationId,
            status: {
              in: [AiInterviewStatus.CREATED, AiInterviewStatus.IN_PROGRESS],
            },
          },
          data: {
            status: AiInterviewStatus.TERMINATED,
            terminationReason:
              dto.targetStage === ApplicationStage.WITHDRAWN
                ? 'Ứng viên đã rút hồ sơ ứng tuyển.'
                : 'Hồ sơ đã chuyển sang trạng thái Chưa phù hợp (Từ chối).',
          },
        });
      }

      const historyEntry = await prisma.applicationStatusHistory.create({
        data: {
          applicationId,
          previousStage: dto.expectedStage,
          newStage: dto.targetStage,
          changedByUserId: userId,
          note,
        },
        select: {
          id: true,
          note: true,
          changedByUserId: true,
          createdAt: true,
        },
      });

      const current = await prisma.application.findUniqueOrThrow({
        where: { id: applicationId },
        select: {
          id: true,
          currentStage: true,
          hrDecision: true,
          hrNotes: true,
          updatedAt: true,
        },
      });

      return {
        ...current,
        previousStage: dto.expectedStage,
        allowedTransitions: allowedApplicationTransitions(current.currentStage),
        historyEntry,
      };
    });

    if (this.notificationsService && application.candidate?.userId) {
      const stageLabels = APPLICATION_STAGE_LABELS;
      const targetLabel = stageLabels[dto.targetStage] || dto.targetStage;
      await this.notificationsService.createNotification({
        recipientUserId: application.candidate.userId,
        applicationId: application.id,
        type: NotificationType.APPLICATION_STATUS_CHANGED,
        title: `Cập nhật trạng thái hồ sơ: ${application.job?.title || 'Công việc'}`,
        message: `Hồ sơ ứng tuyển của bạn đã được chuyển sang giai đoạn "${targetLabel}".`,
        payload: {
          applicationId: application.id,
          previousStage: dto.expectedStage,
          newStage: dto.targetStage,
          jobTitle: application.job?.title,
          note: dto.note || undefined,
        },
      });
    }

    return result;
  }

  async removeForRecruiter(userId: string, applicationId: string) {
    const scope = await this.accessService.recruiterApplicationWhere(userId);

    await this.prisma.$transaction(async (prisma) => {
      await prisma.$queryRaw`SELECT id FROM applications WHERE id = ${applicationId} FOR UPDATE`;
      const application = await prisma.application.findFirst({
        where: { AND: [scope, { id: applicationId }] },
        select: {
          id: true,
          currentStage: true,
        },
      });
      if (!application) {
        throw new NotFoundException('Application not found.');
      }
      if (application.currentStage === ApplicationStage.HIRED) {
        throw new BadRequestException('Không thể xóa hồ sơ ứng viên đã trúng tuyển.');
      }
      await this.contractRetention.confirmApplicationDeletion(prisma, [applicationId]);

      // notification-service owns notifications and purges them through the
      // outbox event (same transaction).
      await this.notificationsService?.purgeByApplicationIds(prisma, [
        applicationId,
      ]);
      await prisma.application.delete({ where: { id: application.id } });
    });

    return {
      message: 'Application and related data permanently deleted.',
      applicationId,
      deleted: true,
    };
  }

  async withdrawApplication(userId: string, applicationId: string) {
    return this.withdraw(userId, applicationId);
  }

  private async assertNoSignedContract(tx: Prisma.TransactionClient, applicationId: string) {
    await tx.$queryRaw`SELECT id FROM applications WHERE id = ${applicationId} FOR UPDATE`;
    const contract = await tx.contract.findUnique({
      where: { applicationId },
      select: { status: true },
    });
    if (contract?.status === ContractStatus.SIGNED) {
      throw new ConflictException('Hợp đồng đã ký. Không thể thay đổi giai đoạn hồ sơ.');
    }
  }

  async withdraw(userId: string, applicationId: string) {
    const candidateId = await this.accessService.candidateProfileId(userId);
    const application = await this.prisma.application.findFirst({
      where: { id: applicationId, candidateId },
      select: {
        id: true,
        currentStage: true,
        candidate: { select: { fullName: true } },
        job: {
          select: {
            id: true,
            title: true,
            recruiter: { select: { userId: true } },
          },
        },
      },
    });

    if (!application) {
      throw new NotFoundException('Application not found.');
    }
    if (application.currentStage === ApplicationStage.WITHDRAWN) {
      throw new ConflictException('Hồ sơ ứng tuyển đã được rút trước đó.');
    }
    if (
      !canTransitionApplication(
        application.currentStage,
        ApplicationStage.WITHDRAWN,
      )
    ) {
      throw new BadRequestException(
        `Không thể rút hồ sơ ở giai đoạn ${application.currentStage}.`,
      );
    }

    const previousStage = application.currentStage;
    const hrDecision = hrDecisionForStage(ApplicationStage.WITHDRAWN);

    const result = await this.prisma.$transaction(async (prisma) => {
      if (previousStage === ApplicationStage.OFFERED) {
        await this.assertNoSignedContract(prisma, applicationId);
      }
      const updated = await prisma.application.updateMany({
        where: {
          id: applicationId,
          candidateId,
          currentStage: previousStage,
        },
        data: {
          currentStage: ApplicationStage.WITHDRAWN,
          hrDecision,
        },
      });

      if (updated.count !== 1) {
        throw new ConflictException(
          'Trạng thái hồ sơ đã thay đổi. Vui lòng tải lại trang và thử lại.',
        );
      }

      await prisma.interviewProcess?.updateMany({
        where: {
          applicationId,
          status: {
            in: [InterviewProcessStatus.DRAFT, InterviewProcessStatus.ACTIVE],
          },
        },
        data: {
          status: InterviewProcessStatus.CANCELLED,
          currentRoundOrder: null,
          completedAt: new Date(),
        },
      });
      await prisma.interviewRound?.updateMany({
        where: {
          process: { applicationId },
          status: {
            in: [
              InterviewRoundStatus.DRAFT,
              InterviewRoundStatus.READY,
              InterviewRoundStatus.SCHEDULED,
              InterviewRoundStatus.IN_PROGRESS,
              InterviewRoundStatus.AWAITING_REVIEW,
            ],
          },
        },
        data: { status: InterviewRoundStatus.CANCELLED },
      });
      await prisma.interview?.updateMany({
        where: {
          applicationId,
          status: {
            in: [
              InterviewStatus.SCHEDULED,
              InterviewStatus.IN_PROGRESS,
              InterviewStatus.RESCHEDULED,
            ],
          },
        },
        data: { status: InterviewStatus.CANCELLED },
      });
      await prisma.aiInterviewSession?.updateMany({
        where: {
          applicationId,
          status: {
            in: [AiInterviewStatus.CREATED, AiInterviewStatus.IN_PROGRESS],
          },
        },
        data: {
          status: AiInterviewStatus.TERMINATED,
          terminationReason: 'Ứng viên đã rút hồ sơ ứng tuyển.',
        },
      });
      await prisma.offer?.updateMany({
        where: {
          applicationId,
          status: OfferStatus.PENDING,
        },
        data: {
          status: OfferStatus.CANCELLED,
        },
      });

      const historyEntry = await prisma.applicationStatusHistory.create({
        data: {
          applicationId,
          previousStage,
          newStage: ApplicationStage.WITHDRAWN,
          changedByUserId: userId,
          note: 'Ứng viên chủ động rút hồ sơ ứng tuyển.',
        },
        select: {
          id: true,
          note: true,
          changedByUserId: true,
          createdAt: true,
        },
      });

      return {
        id: applicationId,
        previousStage,
        currentStage: ApplicationStage.WITHDRAWN,
        hrDecision,
        historyEntry,
      };
    });

    if (this.notificationsService && application.job?.recruiter?.userId) {
      const candidateName = application.candidate?.fullName || 'Ứng viên';
      await this.notificationsService.createNotification({
        recipientUserId: application.job.recruiter.userId,
        applicationId: application.id,
        type: NotificationType.APPLICATION_STATUS_CHANGED,
        title: `Ứng viên đã rút hồ sơ: ${application.job.title}`,
        message: `${candidateName} đã rút hồ sơ ứng tuyển cho vị trí "${application.job.title}".`,
        payload: {
          applicationId: application.id,
          previousStage,
          newStage: ApplicationStage.WITHDRAWN,
          jobId: application.job.id,
          jobTitle: application.job.title,
        },
      });
    }

    return result;
  }

  async findMine(userId: string, query: QueryMyApplicationsDto) {
    const candidateId = await this.accessService.candidateProfileId(userId);
    const where: Prisma.ApplicationWhereInput = {
      candidateId,
      ...(query.applicationId ? { id: query.applicationId } : {}),
      ...(query.stage ? { currentStage: query.stage } : {}),
    };
    const skip = (query.page - 1) * query.limit;

    const [total, applications, unreadSummary] = await Promise.all([
      this.prisma.application.count({ where }),
      this.prisma.application.findMany({
        where,
        skip,
        take: query.limit,
        orderBy: { appliedAt: 'desc' },
        select: {
          id: true,
          currentStage: true,
          processingStatus: true,
          appliedAt: true,
          updatedAt: true,
          statusHistories: {
            orderBy: { createdAt: 'desc' },
            select: {
              id: true,
              previousStage: true,
              newStage: true,
              note: true,
              createdAt: true,
            },
          },
          resume: {
            select: {
              id: true,
              originalFileName: true,
              mimeType: true,
              fileSizeBytes: true,
              createdAt: true,
            },
          },
          job: {
            select: {
              id: true,
              title: true,
              location: true,
              recruiter: {
                select: {
                  title: true,
                  user: {
                    select: {
                      fullName: true,
                      email: true,
                      phone: true,
                    },
                  },
                  company: { select: { id: true, name: true } },
                },
              },
            },
          },
          interviews: {
            orderBy: { scheduledAt: 'desc' },
            select: {
              id: true,
              roundId: true,
              round: {
                select: {
                  id: true,
                  order: true,
                  title: true,
                  status: true,
                  resultScore: true,
                },
              },
              title: true,
              type: true,
              status: true,
              candidateResponse: true,
              candidateNotes: true,
              proposedSlots: true,
              scheduledAt: true,
              durationMinutes: true,
              locationOrLink: true,
              createdAt: true,
            },
          },
          interviewProcess: {
            select: {
              id: true,
              status: true,
              currentRoundOrder: true,
              rounds: {
                orderBy: { order: 'asc' },
                select: {
                  id: true,
                  order: true,
                  title: true,
                  status: true,
                  conductedBy: true,
                  mode: true,
                  scheduledAt: true,
                  resultScore: true,
                },
              },
            },
          },
          aiInterviewSessions: {
            orderBy: { createdAt: 'desc' },
            select: {
              id: true,
              roundId: true,
              round: {
                select: {
                  id: true,
                  order: true,
                  title: true,
                  status: true,
                  resultScore: true,
                },
              },
              status: true,
              launchUrl: true,
              expiresAt: true,
              startedAt: true,
              completedAt: true,
              createdAt: true,
            },
          },
          offer: true,
        },
      }),
      // Notifications live in notification-service (own database).
      this.notificationsService?.getUnreadSummary(userId) ?? {
        unreadCount: 0,
        applicationIdsWithUnread: new Set<string>(),
      },
    ]);

    return {
      data: applications.map((application) => ({
        id: application.id,
        job: {
          id: application.job.id,
          title: application.job.title,
          location: application.job.location,
          company: application.job.recruiter.company,
          recruiter: application.job.recruiter
            ? {
                title: application.job.recruiter.title,
                fullName: application.job.recruiter.user?.fullName,
                email: application.job.recruiter.user?.email,
                phone: application.job.recruiter.user?.phone,
              }
            : null,
        },
        currentStage: application.currentStage,
        processingStatus: application.processingStatus,
        hasUnreadUpdate: unreadSummary.applicationIdsWithUnread.has(
          application.id,
        ),
        interviews: application.interviews,
        interviewProcess: application.interviewProcess,
        aiInterviewSessions: application.aiInterviewSessions,
        offer: application.offer,
        statusHistories: application.statusHistories,
        resume: application.resume,
        appliedAt: application.appliedAt,
        updatedAt: application.updatedAt,
      })),
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  private latestScore(row: RecruiterApplicationListRecord): number | null {
    const score = row.aiMatchingResults[0]?.overallScore;
    return score === undefined ? null : Number(score);
  }

  private compareApplicationRows(
    left: RecruiterApplicationListRecord,
    right: RecruiterApplicationListRecord,
    sortBy: ApplicationSortBy,
    sortOrder: SortOrder,
  ): number {
    let comparison: number;
    if (sortBy === ApplicationSortBy.APPLIED_AT) {
      comparison = left.appliedAt.getTime() - right.appliedAt.getTime();
    } else if (sortBy === ApplicationSortBy.UPDATED_AT) {
      comparison = left.updatedAt.getTime() - right.updatedAt.getTime();
    } else {
      const leftScore = this.latestScore(left);
      const rightScore = this.latestScore(right);
      if (leftScore === null && rightScore === null) comparison = 0;
      else if (leftScore === null) return 1;
      else if (rightScore === null) return -1;
      else comparison = leftScore - rightScore;
    }

    return sortOrder === SortOrder.ASC ? comparison : -comparison;
  }

  private toRecruiterListItem(
    row: RecruiterApplicationListRecord,
    includeAiRanking = true,
  ) {
    const latest = row.aiMatchingResults[0];
    return {
      id: row.id,
      job: row.job,
      candidate: {
        id: row.candidate.id,
        desiredTitle: row.candidate.desiredTitle,
        ...row.candidate.user,
      },
      currentStage: row.currentStage,
      hrDecision: row.hrDecision,
      processingStatus: row.processingStatus,
      latestAiResult:
        includeAiRanking && latest
          ? {
              overallScore: Number(latest.overallScore),
              matchLevel: latest.matchLevel,
              confidenceScore:
                latest.confidenceScore === null
                  ? null
                  : Number(latest.confidenceScore),
              version: latest.version,
            }
          : null,
      aiRankingLocked: !includeAiRanking,
      appliedAt: row.appliedAt,
      updatedAt: row.updatedAt,
      allowedTransitions: allowedApplicationTransitions(row.currentStage),
    };
  }

  private serializeJob<T extends Record<string, unknown>>(job: T): T {
    return Object.fromEntries(
      Object.entries(job).map(([key, value]) => [
        key,
        value instanceof Prisma.Decimal ? Number(value) : value,
      ]),
    ) as T;
  }

  private serializeAiResult<T extends Record<string, unknown>>(result: T): T {
    return Object.fromEntries(
      Object.entries(result).map(([key, value]) => [
        key,
        value instanceof Prisma.Decimal ? Number(value) : value,
      ]),
    ) as T;
  }

  /** True when the profile holds anything the AI matching can score. */
  private hasApplicableProfile(profile: CandidateForApplication): boolean {
    return (
      profile.candidateSkills.length > 0 ||
      profile.workExperiences.length > 0 ||
      profile.educations.length > 0 ||
      profile.projects.length > 0
    );
  }

  private buildProfileSnapshot(
    profile: CandidateForApplication,
    resume: ResumeForApplication | null,
    job: JobForApplication,
    capturedAt: Date,
  ) {
    return this.payloadBuilder.buildProfileSnapshot(
      profile,
      resume,
      job,
      capturedAt,
    );
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : 'Unknown error';
  }
}
