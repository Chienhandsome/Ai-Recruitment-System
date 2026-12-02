import {
  BadGatewayException,
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AiInterviewStatus,
  JobStatus,
  MatchLevel,
  PackageAudience,
  Prisma,
  ResumeParsingStatus,
} from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { EntitlementsService } from '../billing/entitlements.service';
import { USAGE_FEATURES } from '../billing/billing.types';
import { AiInterviewsService } from '../interviews/ai-interviews.service';
import { AiMatchingClient } from '../evaluation/ai-matching.client';
import { EvaluationPayloadBuilderService } from '../evaluation/evaluation-payload.builder.service';
import {
  evaluationCandidateInclude,
  evaluationJobInclude,
  evaluationResumeSelect,
  type EvaluationRequestPayload,
} from '../evaluation/evaluation-payload.builder';
import { CreateJdFitAnalysisDto } from './dto/create-jd-fit-analysis.dto';
import { CreateCandidateMockInterviewDto } from './dto/create-candidate-mock-interview.dto';
import { mapAiResultToCandidateJdFit } from './jd-fit-ai.mapper';

@Injectable()
export class CandidateInsightsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly entitlements: EntitlementsService,
    private readonly aiInterviews: AiInterviewsService,
    private readonly payloadBuilder: EvaluationPayloadBuilderService,
    private readonly aiMatching: AiMatchingClient,
  ) {}

  async analyzeJdFit(userId: string, dto: CreateJdFitAnalysisDto) {
    // 1) Idempotency: same requestId never re-calls AI / re-consumes quota
    const existingUsage = await this.entitlements.findUsageByRequestId(
      userId,
      dto.requestId,
    );
    if (existingUsage) {
      const existing = await this.prisma.candidateJdFitAnalysis.findUnique({
        where: { requestId: dto.requestId },
      });
      if (existing) {
        return { ...this.serializeAnalysis(existing), reused: true };
      }
    }

    // 2) Entitlement / quota gate before AI
    await this.entitlements.assertCandidateJdFit(userId);

    const candidate = await this.prisma.candidateProfile.findUnique({
      where: { userId },
      include: evaluationCandidateInclude,
    });
    if (!candidate) {
      throw new NotFoundException('Không tìm thấy hồ sơ ứng viên.');
    }

    // 2b) HR-consistent path: when the candidate already applied to this job
    // and did not pick a specific CV, reuse the application's stored snapshot —
    // the exact input the HR evaluation was computed from — so both sides score
    // identically. Skipped when the candidate explicitly chooses another CV
    // (dto.resumeId) or when the snapshot is missing/invalid.
    const application = await this.prisma.application.findFirst({
      where: { jobId: dto.jobId, candidateId: candidate.id },
      select: { id: true, resumeId: true, profileSnapshot: true },
    });

    let evaluationPayload: EvaluationRequestPayload | null = null;
    let analysisResumeId: string | undefined;

    // JD-fit analyses are still stored against a CV, so an application made
    // with the profile only (no CV attached) takes the fresh-payload path.
    if (!dto.resumeId && application?.resumeId) {
      evaluationPayload =
        this.payloadBuilder.buildEvaluationRequestFromSnapshot(
          application.id,
          application.profileSnapshot,
        );
      if (evaluationPayload) {
        analysisResumeId = application.resumeId;
      }
    }

    if (!evaluationPayload) {
      const resumeRef = await this.resolveParsedResumeForJdFit({
        candidateId: candidate.id,
        primaryResumeId: candidate.primaryResumeId,
        preferredResumeId: dto.resumeId,
        jobId: dto.jobId,
      });

      const resume = await this.prisma.resume.findFirst({
        where: {
          id: resumeRef.id,
          candidateId: candidate.id,
          parsingStatus: ResumeParsingStatus.PARSED,
        },
        select: evaluationResumeSelect,
      });
      if (!resume) {
        throw new ForbiddenException(
          'resumeId không thuộc tài khoản của bạn hoặc chưa parse xong.',
        );
      }

      const job = await this.prisma.jobPosting.findFirst({
        where: {
          id: dto.jobId,
          status: JobStatus.PUBLISHED,
          OR: [{ expiryDate: null }, { expiryDate: { gt: new Date() } }],
        },
        include: evaluationJobInclude,
      });
      if (!job) {
        throw new NotFoundException(
          'Tin tuyển dụng không tồn tại hoặc không còn mở.',
        );
      }

      const scopedProfile = this.payloadBuilder.scopeCandidateProfileToResume(
        candidate,
        resume.id,
      );

      evaluationPayload = this.payloadBuilder.buildEvaluationRequest({
        applicationId: application?.id ?? `candidate-jd-fit:${dto.requestId}`,
        profile: scopedProfile,
        resume,
        job,
      });
      analysisResumeId = resume.id;
    }

    if (!analysisResumeId) {
      throw new BadRequestException('Không xác định được CV để phân tích. Vui lòng chọn lại CV.');
    }

    // 3) Call shared AI Matching Engine — failures must not consume quota
    let mapped: ReturnType<typeof mapAiResultToCandidateJdFit>;
    try {
      const aiResult = await this.aiMatching.evaluate(evaluationPayload);
      mapped = mapAiResultToCandidateJdFit(aiResult);
    } catch (error) {
      this.aiMatching.toHttpException(error);
    }

    // 4) Consume quota only after AI success, then persist (refund on DB failure)
    const consume = await this.entitlements.consumeQuotaAtomically({
      userId,
      audience: PackageAudience.CANDIDATE,
      featureCode: USAGE_FEATURES.JD_FIT_ANALYSIS,
      requestId: dto.requestId,
      quotaField: 'jdFitRemaining',
      refType: 'job',
      refId: dto.jobId,
    });

    if (consume.reused) {
      const existing = await this.prisma.candidateJdFitAnalysis.findUnique({
        where: { requestId: dto.requestId },
      });
      if (existing) {
        return { ...this.serializeAnalysis(existing), reused: true };
      }
    }

    const entitlement = await this.entitlements.getEffectiveEntitlement(
      userId,
      PackageAudience.CANDIDATE,
    );

    try {
      const saved = await this.prisma.candidateJdFitAnalysis.create({
        data: {
          userId,
          entitlementId: entitlement.entitlementId,
          jobId: dto.jobId,
          resumeId: analysisResumeId,
          requestId: dto.requestId,
          overallScore: mapped.overallScore,
          matchLevel: mapped.matchLevel,
          analysis: mapped.analysis as Prisma.InputJsonValue,
          suggestions: mapped.suggestions as Prisma.InputJsonValue,
        },
      });
      return { ...this.serializeAnalysis(saved), reused: false };
    } catch (error) {
      await this.entitlements.refundQuotaForRequest({
        userId,
        requestId: dto.requestId,
        quotaField: 'jdFitRemaining',
      });
      throw error;
    }
  }

  async listMyJdFitAnalyses(userId: string, jobId?: string) {
    const rows = await this.prisma.candidateJdFitAnalysis.findMany({
      where: {
        userId,
        ...(jobId ? { jobId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        job: { select: { id: true, title: true, jobCode: true } },
      },
    });
    return rows.map((row) => ({
      ...this.serializeAnalysis(row),
      job: row.job,
    }));
  }

  async getLatestJdFitForJob(userId: string, jobId: string) {
    const row = await this.prisma.candidateJdFitAnalysis.findFirst({
      where: { userId, jobId },
      orderBy: { createdAt: 'desc' },
    });
    if (!row) {
      return null;
    }
    return { ...this.serializeAnalysis(row), reused: true };
  }

  async createMockInterview(
    userId: string,
    dto: CreateCandidateMockInterviewDto,
  ) {
    const existingUsage = await this.entitlements.findUsageByRequestId(
      userId,
      dto.requestId,
    );
    if (existingUsage?.refId) {
      const session = await this.prisma.aiInterviewSession.findUnique({
        where: { id: existingUsage.refId },
      });
      if (session) {
        await this.assertSessionOwnedByCandidate(userId, session.applicationId);
        return {
          reused: true,
          session: {
            id: session.id,
            launchUrl: session.launchUrl,
            expiresAt: session.expiresAt,
            status: session.status,
          },
        };
      }
    }

    await this.entitlements.assertCandidateMockInterview(userId);

    const job = await this.prisma.jobPosting.findFirst({
      where: {
        id: dto.jobId,
        status: JobStatus.PUBLISHED,
        OR: [{ expiryDate: null }, { expiryDate: { gt: new Date() } }],
      },
      select: { id: true, title: true },
    });
    if (!job) {
      throw new NotFoundException(
        'Tin tuyển dụng không tồn tại hoặc không còn mở.',
      );
    }

    const candidate = await this.prisma.candidateProfile.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!candidate) {
      throw new NotFoundException('Không tìm thấy hồ sơ ứng viên.');
    }

    const application = await this.prisma.application.findFirst({
      where: {
        candidateId: candidate.id,
        jobId: job.id,
        ...(dto.applicationId ? { id: dto.applicationId } : {}),
      },
      select: { id: true },
    });
    if (!application) {
      throw new BadRequestException(
        'Cần ứng tuyển vào tin này trước khi luyện phỏng vấn AI theo JD.',
      );
    }

    let sessionResult: {
      id: string;
      launchUrl: string;
      expiresAt: Date;
      status: string;
    };

    try {
      const created = await this.aiInterviews.createForCandidate(userId, {
        applicationId: application.id,
        openingQuestions: [
          `Hãy giới thiệu ngắn gọn về kinh nghiệm phù hợp với vị trí ${job.title}.`,
          'Bạn giải quyết xung đột trong team như thế nào?',
        ],
        competencies: [
          'technical_experience',
          'problem_solving',
          'communication',
        ],
        maxQuestions: 6,
        expiresInHours: 72,
      });
      sessionResult = {
        id: created.id,
        launchUrl: created.launchUrl,
        expiresAt: created.expiresAt,
        status: created.status,
      };
    } catch (error) {
      throw new BadGatewayException(
        error instanceof Error
          ? `Tạo phiên phỏng vấn AI thất bại, quota không bị trừ: ${error.message}`
          : 'Tạo phiên phỏng vấn AI thất bại, quota không bị trừ.',
      );
    }

    const consume = await this.entitlements.consumeQuotaAtomically({
      userId,
      audience: PackageAudience.CANDIDATE,
      featureCode: USAGE_FEATURES.AI_MOCK_INTERVIEW,
      requestId: dto.requestId,
      quotaField: 'mockInterviewRemaining',
      refType: 'ai_interview_session',
      refId: sessionResult.id,
    });

    if (consume.reused) {
      return { reused: true, session: sessionResult };
    }

    // Remember which usage record paid for this room so an unused room can be refunded.
    await this.prisma.$executeRaw`
      UPDATE ai_interview_sessions
      SET config = config || ${JSON.stringify({ quotaRequestId: dto.requestId })}::jsonb
      WHERE id = ${sessionResult.id}
    `.catch(() => undefined);

    return { reused: false, session: sessionResult };
  }

  /**
   * Refund the quota of mock rooms that were paid for but never started
   * (candidate could not open the room, or never used it before it expired).
   */
  private async refundUnusedMockSessions(userId: string) {
    const stale = await this.prisma.aiInterviewSession.findMany({
      where: {
        createdByUserId: userId,
        roundId: null,
        startedAt: null,
        status: { in: [AiInterviewStatus.CREATED, AiInterviewStatus.EXPIRED] },
        expiresAt: { lt: new Date() },
      },
      select: { id: true, config: true },
      take: 20,
    });
    for (const item of stale) {
      const config = (item.config ?? {}) as Record<string, unknown>;
      const requestId = config.quotaRequestId;
      if (typeof requestId !== 'string' || config.quotaRefunded === true) {
        continue;
      }
      // Local status can be stale if a callback was lost: confirm with interview-service.
      const used = await this.aiInterviews.wasCandidateMockSessionUsed(userId, item.id);
      if (used !== false) {
        continue;
      }
      try {
        await this.entitlements.refundQuotaForRequest({
          userId,
          requestId,
          quotaField: 'mockInterviewRemaining',
        });
        await this.prisma.aiInterviewSession.update({
          where: { id: item.id },
          data: {
            config: { ...config, quotaRefunded: true } as Prisma.InputJsonValue,
          },
        });
      } catch {
        // retried on the next listing
      }
    }
  }

  async listMockInterviews(userId: string, jobId?: string) {
    await this.refundUnusedMockSessions(userId);
    const items = await this.aiInterviews.findCandidateMockSessions(
      userId,
      jobId,
    );
    return { items };
  }

  private async assertSessionOwnedByCandidate(
    userId: string,
    applicationId: string,
  ) {
    const application = await this.prisma.application.findFirst({
      where: {
        id: applicationId,
        candidate: { userId },
      },
      select: { id: true },
    });
    if (!application) {
      throw new ForbiddenException(
        'Bạn không có quyền truy cập phiên phỏng vấn này.',
      );
    }
  }

  /**
   * Prefer explicit resumeId → primary if PARSED → application CV for this job →
   * latest PARSED resume. Surface clear Vietnamese errors when CV is missing/stuck.
   */
  private async resolveParsedResumeForJdFit(params: {
    candidateId: string;
    primaryResumeId: string | null;
    preferredResumeId?: string;
    jobId: string;
  }): Promise<{ id: string }> {
    const { candidateId, primaryResumeId, preferredResumeId, jobId } = params;

    const findParsed = (id: string) =>
      this.prisma.resume.findFirst({
        where: {
          id,
          candidateId,
          parsingStatus: ResumeParsingStatus.PARSED,
        },
        select: { id: true },
      });

    if (preferredResumeId) {
      const owned = await this.prisma.resume.findFirst({
        where: { id: preferredResumeId, candidateId },
        select: { id: true, parsingStatus: true },
      });
      if (!owned) {
        throw new ForbiddenException(
          'resumeId không thuộc tài khoản của bạn.',
        );
      }
      if (owned.parsingStatus !== ResumeParsingStatus.PARSED) {
        throw new BadRequestException(
          `CV đang ở trạng thái ${owned.parsingStatus}. Đợi parse xong hoặc tải lại CV tại hồ sơ trước khi phân tích.`,
        );
      }
      return { id: owned.id };
    }

    if (primaryResumeId) {
      const primary = await findParsed(primaryResumeId);
      if (primary) return primary;
    }

    const application = await this.prisma.application.findFirst({
      where: { jobId, candidateId },
      select: { resumeId: true },
    });
    if (application?.resumeId) {
      const fromApp = await findParsed(application.resumeId);
      if (fromApp) return fromApp;
    }

    const latestParsed = await this.prisma.resume.findFirst({
      where: {
        candidateId,
        parsingStatus: ResumeParsingStatus.PARSED,
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    if (latestParsed) return latestParsed;

    const anyResume = await this.prisma.resume.findFirst({
      where: { candidateId },
      orderBy: { createdAt: 'desc' },
      select: { id: true, parsingStatus: true },
    });
    if (!anyResume) {
      throw new BadRequestException(
        'Bạn chưa có CV. Vào hồ sơ ứng viên để tải CV trước khi phân tích CV–JD.',
      );
    }

    throw new BadRequestException(
      `CV chưa parse xong (trạng thái: ${anyResume.parsingStatus}). Vào hồ sơ đợi xử lý hoặc tải lại CV.`,
    );
  }

  private serializeAnalysis(row: {
    id: string;
    jobId: string;
    resumeId: string;
    requestId: string;
    overallScore: unknown;
    matchLevel: MatchLevel | null;
    analysis: unknown;
    suggestions: unknown;
    createdAt: Date;
  }) {
    return {
      id: row.id,
      jobId: row.jobId,
      resumeId: row.resumeId,
      requestId: row.requestId,
      overallScore: Number(row.overallScore),
      matchLevel: row.matchLevel,
      analysis: row.analysis,
      suggestions: row.suggestions,
      createdAt: row.createdAt,
      disclaimer:
        'Điểm số do AI hỗ trợ đánh giá dựa trên CV và yêu cầu công việc, chỉ mang tính tham khảo.',
    };
  }
}
