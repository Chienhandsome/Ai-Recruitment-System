import {
  BadRequestException,
  BadGatewayException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  AiInterviewStatus,
  ApplicationStage,
  NotificationType,
  InterviewConductedBy,
  InterviewMode,
  InterviewProcessStatus,
  InterviewPurpose,
  InterviewRoundStatus,
  Prisma,
} from '@prisma/client';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { Readable } from 'node:stream';
import type { Response as ExpressResponse } from 'express';
import { PrismaService } from '../../database/prisma.service';
import { ApplicationAccessService } from '../applications/application-access.service';
import {
  canTransitionApplication,
  hrDecisionForStage,
} from '../applications/application-stage-machine';
import { NotificationsService } from '../notifications/notifications.service';
import {
  aiInterviewCallbackSchema,
  type AiInterviewCallback,
  interviewServiceCreateResponseSchema,
} from './ai-interview.schemas';
import { CreateAiInterviewDto } from './dto/create-ai-interview.dto';
import {
  DecideInterviewRoundDto,
  InterviewRoundDecision,
} from './dto/decide-interview-round.dto';
import { InterviewProcessService } from './interview-process.service';

type CallbackHeaders = {
  eventId?: string;
  timestamp?: string;
  signature?: string;
};

@Injectable()
export class AiInterviewsService {
  private readonly logger = new Logger(AiInterviewsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly accessService: ApplicationAccessService,
    private readonly notificationsService: NotificationsService,
    @Optional()
    private readonly interviewProcessService?: InterviewProcessService,
  ) {}

  async create(userId: string, dto: CreateAiInterviewDto) {
    return this.createSession(userId, dto, 'recruiter');
  }

  async createForCandidate(userId: string, dto: CreateAiInterviewDto) {
    return this.createSession(userId, dto, 'candidate');
  }

  private async createSession(
    userId: string,
    dto: CreateAiInterviewDto,
    actor: 'recruiter' | 'candidate',
  ) {
    const applicationWhere =
      actor === 'recruiter'
        ? {
            AND: [
              await this.accessService.recruiterApplicationWhere(userId),
              { id: dto.applicationId },
            ],
          }
        : {
            id: dto.applicationId,
            candidate: { userId },
          };

    const application = await this.prisma.application.findFirst({
      where: applicationWhere,
      select: {
        id: true,
        profileSnapshot: true,
        currentStage: true,
        candidate: {
          select: {
            id: true,
            userId: true,
            fullName: true,
            email: true,
            desiredTitle: true,
            professionalSummary: true,
            candidateSkills: {
              select: {
                proficiencyLevel: true,
                isPrimary: true,
                sourceText: true,
                skill: { select: { name: true } },
              },
            },
            workExperiences: true,
            educations: true,
            projects: true,
            certificates: true,
          },
        },
        resume: {
          select: {
            id: true,
            parsedData: {
              select: {
                summary: true,
                totalYearsExperience: true,
                educationData: true,
                experienceData: true,
                certificateData: true,
                projectData: true,
                languageData: true,
                rawParsedJson: true,
              },
            },
          },
        },
        job: {
          select: {
            id: true,
            jobCode: true,
            title: true,
            description: true,
            requirements: true,
            employmentType: true,
            experienceLevel: true,
            requiredExperienceYears: true,
            location: true,
            recruiter: { select: { userId: true } },
            jobSkills: {
              select: {
                requirementType: true,
                minimumProficiency: true,
                minYearsExperience: true,
                weight: true,
                skill: { select: { name: true } },
              },
            },
          },
        },
      },
    });

    if (!application) {
      throw new NotFoundException(
        actor === 'candidate'
          ? 'Đơn ứng tuyển không tồn tại hoặc không thuộc về bạn.'
          : 'Đơn ứng tuyển không tồn tại hoặc bạn không có quyền truy cập.',
      );
    }

    // Skip multi-round process scaffolding for candidate self-practice mocks.
    let targetRoundId =
      actor === 'candidate' ? undefined : dto.roundId;

    if (targetRoundId) {
      const round = await this.prisma.interviewRound.findFirst({
        where: {
          id: targetRoundId,
          process: { applicationId: application.id },
        },
        select: { id: true, conductedBy: true, status: true },
      });
      if (!round) {
        throw new NotFoundException('Không tìm thấy vòng phỏng vấn tương ứng.');
      }
      if (round.conductedBy !== InterviewConductedBy.AI) {
        throw new ConflictException(
          'Vòng này phải do người phỏng vấn thực hiện.',
        );
      }
      if (round.status !== InterviewRoundStatus.READY) {
        throw new ConflictException(
          'Vòng phỏng vấn chưa sẵn sàng hoặc đã được tạo link.',
        );
      }
    } else if (
      actor === 'recruiter' &&
      this.prisma.interviewProcess?.findUnique
    ) {
      let interviewProc = await this.prisma.interviewProcess.findUnique({
        where: { applicationId: application.id },
        include: {
          rounds: { orderBy: { order: 'desc' }, take: 1 },
        },
      });

      if (!interviewProc && this.prisma.interviewProcess?.create) {
        interviewProc = await this.prisma.interviewProcess.create({
          data: {
            applicationId: application.id,
            createdByUserId: userId,
            status: InterviewProcessStatus.ACTIVE,
            startedAt: new Date(),
          },
          include: {
            rounds: { orderBy: { order: 'desc' }, take: 1 },
          },
        });
      } else if (
        interviewProc &&
        interviewProc.status === InterviewProcessStatus.DRAFT &&
        this.prisma.interviewProcess?.update
      ) {
        await this.prisma.interviewProcess.update({
          where: { id: interviewProc.id },
          data: {
            status: InterviewProcessStatus.ACTIVE,
            startedAt: interviewProc.startedAt || new Date(),
          },
        });
      }

      if (interviewProc && this.prisma.interviewRound?.create) {
        const nextOrder = (interviewProc.rounds?.[0]?.order ?? 0) + 1;
        const round = await this.prisma.interviewRound.create({
          data: {
            processId: interviewProc.id,
            order: nextOrder,
            title: 'Phỏng vấn sơ tuyển tự động qua AI',
            description:
              'Bài phỏng vấn tương tác giọng nói / video tự động với trợ lý AI.',
            conductedBy: InterviewConductedBy.AI,
            mode: InterviewMode.ASYNC_WEB,
            purpose: InterviewPurpose.SCREENING,
            status: InterviewRoundStatus.READY,
            durationMinutes: 30,
          },
        });

        if (this.prisma.interviewProcess?.update) {
          await this.prisma.interviewProcess.update({
            where: { id: interviewProc.id },
            data: { currentRoundOrder: nextOrder },
          });
        }

        targetRoundId = round.id;
      }
    }

    const interviewServiceUrl = (
      process.env.INTERVIEW_SERVICE_URL ?? 'http://127.0.0.1:8010'
    ).replace(/\/$/, '');
    const callbackBaseUrl = (
      process.env.RECRUITMENT_PUBLIC_API_URL ?? 'http://localhost:3001/api'
    ).replace(/\/$/, '');
    const systemKey =
      process.env.INTERVIEW_SYSTEM_API_KEY ?? 'dev-interview-system-key';
    const config = {
      opening_questions: dto.openingQuestions.map((item) => item.trim()),
      competencies: dto.competencies.map((item) => item.trim()),
      max_questions: dto.maxQuestions,
    };
    const cv = {
      profile_snapshot: application.profileSnapshot,
      candidate_profile: {
        desired_title: application.candidate.desiredTitle,
        professional_summary: application.candidate.professionalSummary,
        skills: application.candidate.candidateSkills.map((item) => ({
          name: item.skill.name,
          proficiency_level: item.proficiencyLevel,
          is_primary: item.isPrimary,
          evidence: item.sourceText,
        })),
        work_experiences: application.candidate.workExperiences,
        educations: application.candidate.educations,
        projects: application.candidate.projects,
        certificates: application.candidate.certificates,
      },
      // Null when the candidate applied with the profile only.
      parsed_resume: application.resume?.parsedData ?? null,
    };
    const jd = {
      id: application.job.id,
      code: application.job.jobCode,
      title: application.job.title,
      description: application.job.description,
      requirements: application.job.requirements,
      employment_type: application.job.employmentType,
      experience_level: application.job.experienceLevel,
      required_experience_years: application.job.requiredExperienceYears,
      location: application.job.location,
      skills: application.job.jobSkills.map((item) => ({
        name: item.skill.name,
        requirement_type: item.requirementType,
        minimum_proficiency: item.minimumProficiency,
        minimum_years: item.minYearsExperience,
        weight: Number(item.weight),
      })),
    };

    let response: Response;
    try {
      response = await fetch(`${interviewServiceUrl}/v1/internal/interviews`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Interview-System-Key': systemKey,
        },
        body: JSON.stringify({
          recruitment_application_id: application.id,
          candidate: {
            id: application.candidate.id,
            email: application.candidate.email,
            display_name: application.candidate.fullName,
          },
          cv,
          jd,
          config,
          expires_in_hours: dto.expiresInHours,
          callback_url: `${callbackBaseUrl}/interviews/ai/callback`,
        }),
        signal: AbortSignal.timeout(60_000),
      });
    } catch (error) {
      this.logger.error(`Interview Service unavailable: ${String(error)}`);
      throw new ServiceUnavailableException(
        'Interview Service đang khởi động hoặc chưa phản hồi, vui lòng thử lại sau vài giây.',
      );
    }

    if (!response.ok) {
      const detail = await response.text();
      this.logger.error(
        `Interview Service create failed (${response.status}): ${detail.slice(0, 500)}`,
      );
      let reason = `Interview Service HTTP ${response.status}`;
      try {
        const parsed = JSON.parse(detail) as {
          detail?: unknown;
          message?: string;
        };
        if (typeof parsed.message === 'string') {
          reason = parsed.message;
        } else if (typeof parsed.detail === 'string') {
          reason = parsed.detail;
        } else if (Array.isArray(parsed.detail) && parsed.detail[0]) {
          const first = parsed.detail[0] as { msg?: string };
          if (typeof first.msg === 'string') reason = first.msg;
        }
      } catch {
        if (detail.trim()) reason = detail.slice(0, 240);
      }
      throw new BadGatewayException(
        `Không thể tạo cuộc phỏng vấn AI: ${reason}`,
      );
    }

    const parsedResponse = interviewServiceCreateResponseSchema.safeParse(
      await response.json(),
    );
    if (!parsedResponse.success) {
      this.logger.error(
        `Invalid Interview Service response: ${parsedResponse.error.message}`,
      );
      throw new BadGatewayException(
        'Interview Service trả về dữ liệu không hợp lệ.',
      );
    }

    const remote = parsedResponse.data;
    const isMockSession = actor === 'candidate';
    const storedConfig = isMockSession
      ? { ...(config as Record<string, unknown>), isMock: true }
      : config;

    const session = await this.prisma.$transaction(async (prisma) => {
      const created = await prisma.aiInterviewSession.create({
        data: {
          applicationId: application.id,
          roundId: targetRoundId,
          interviewServiceId: remote.interview_id,
          status: AiInterviewStatus.CREATED,
          launchUrl: remote.launch_url,
          expiresAt: new Date(remote.expires_at),
          config: storedConfig,
          createdByUserId: userId,
        },
      });

      if (targetRoundId) {
        await prisma.interviewRound.update({
          where: { id: targetRoundId },
          data: {
            status: InterviewRoundStatus.SCHEDULED,
            evaluationCriteria: config,
          },
        });
      }

      if (!isMockSession) {
        if (
          application.currentStage !== ApplicationStage.INTERVIEW_SCHEDULED &&
          canTransitionApplication(
            application.currentStage,
            ApplicationStage.INTERVIEW_SCHEDULED,
          )
        ) {
          await prisma.application.update({
            where: { id: application.id },
            data: {
              currentStage: ApplicationStage.INTERVIEW_SCHEDULED,
              hrDecision: hrDecisionForStage(
                ApplicationStage.INTERVIEW_SCHEDULED,
              ),
            },
          });
        }

        await prisma.applicationStatusHistory.create({
          data: {
            applicationId: application.id,
            previousStage: application.currentStage,
            newStage:
              application.currentStage ===
                ApplicationStage.INTERVIEW_SCHEDULED ||
              !canTransitionApplication(
                application.currentStage,
                ApplicationStage.INTERVIEW_SCHEDULED,
              )
                ? application.currentStage
                : ApplicationStage.INTERVIEW_SCHEDULED,
            changedByUserId: userId,
            note: `Đã tạo phỏng vấn online với AI, hết hạn ${new Date(remote.expires_at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}.`,
          },
        });
      }
      return created;
    });

    if (!isMockSession && application.candidate.userId) {
      await this.notificationsService.createNotification({
        recipientUserId: application.candidate.userId,
        applicationId: application.id,
        type: NotificationType.INTERVIEW_SCHEDULED,
        title: `Mời phỏng vấn online với AI: ${application.job.title}`,
        message: `Bạn có một cuộc phỏng vấn online với AI. Link chỉ được sử dụng một lần và hết hạn lúc ${new Date(remote.expires_at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}.`,
        payload: {
          applicationId: application.id,
          aiInterviewSessionId: session.id,
          launchUrl: remote.launch_url,
          expiresAt: remote.expires_at,
          jobTitle: application.job.title,
          mode: 'AI_ONLINE',
        },
      });
    }

    return this.serializeSession(session);
  }

  async findForApplication(userId: string, applicationId: string) {
    const scope = await this.accessService.recruiterApplicationWhere(userId);
    const application = await this.prisma.application.findFirst({
      where: { AND: [scope, { id: applicationId }] },
      select: { id: true },
    });
    if (!application) {
      throw new NotFoundException('Không tìm thấy đơn ứng tuyển.');
    }
    const allSessions = await this.prisma.aiInterviewSession.findMany({
      where: { applicationId },
      orderBy: { createdAt: 'desc' },
    });
    const sessions = allSessions.filter(
      (s) => s.roundId !== null || !(s.config as any)?.isMock,
    );

    const pendingSession = sessions.find(
      (s) => s.status !== AiInterviewStatus.COMPLETED,
    );
    if (pendingSession) {
      try {
        await this.reconcileSessionWithService(pendingSession);
        const refreshedAll = await this.prisma.aiInterviewSession.findMany({
          where: { applicationId },
          orderBy: { createdAt: 'desc' },
        });
        const refreshed = refreshedAll.filter(
          (s) => s.roundId !== null || !(s.config as any)?.isMock,
        );
        return refreshed.map((item) => this.serializeSession(item));
      } catch (err) {
        this.logger.debug(
          `Auto-reconcile on findForApplication ignored: ${String(err)}`,
        );
      }
    }

    return sessions.map((item) => this.serializeSession(item));
  }

  async findCandidateMockSessions(userId: string, jobId?: string) {
    const sessions = await this.prisma.aiInterviewSession.findMany({
      where: {
        createdByUserId: userId,
        roundId: null,
        ...(jobId ? { application: { jobId } } : {}),
      },
      include: {
        application: {
          select: {
            id: true,
            jobId: true,
            job: { select: { id: true, title: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return sessions.map((item) => this.serializeSession(item));
  }

  async findOne(userId: string, id: string) {
    const session = await this.findAuthorizedSession(userId, id);
    if (session.status !== AiInterviewStatus.COMPLETED) {
      try {
        await this.reconcileSessionWithService(session);
        const refreshed = await this.findAuthorizedSession(userId, id);
        return this.serializeSession(refreshed);
      } catch (err) {
        this.logger.debug(`Auto-reconcile on findOne ignored: ${String(err)}`);
      }
    }
    return this.serializeSession(session);
  }

  async syncSession(userId: string, id: string) {
    const session = await this.findAuthorizedSession(userId, id);
    await this.reconcileSessionWithService(session);
    return this.findOne(userId, id);
  }

  async downloadVideo(
    userId: string,
    id: string,
    videoId: string,
    inline = false,
  ) {
    const session = await this.findAuthorizedSession(userId, id);
    const videos = Array.isArray(session.videos) ? session.videos : [];
    const video = videos.find(
      (item) =>
        typeof item === 'object' &&
        item !== null &&
        !Array.isArray(item) &&
        item.id === videoId,
    );
    if (!video) {
      throw new NotFoundException(
        'Không tìm thấy video trong kết quả phỏng vấn.',
      );
    }

    const serviceUrl = (
      process.env.INTERVIEW_SERVICE_URL ?? 'http://127.0.0.1:8010'
    ).replace(/\/$/, '');
    const systemKey =
      process.env.INTERVIEW_SYSTEM_API_KEY ?? 'dev-interview-system-key';
    let response: Response;
    try {
      response = await fetch(
        `${serviceUrl}/v1/internal/interviews/${session.interviewServiceId}/videos/${videoId}`,
        {
          headers: { 'X-Interview-System-Key': systemKey },
          signal: AbortSignal.timeout(60_000),
        },
      );
    } catch (error) {
      this.logger.error(`Video proxy failed: ${String(error)}`);
      throw new ServiceUnavailableException(
        'Không thể kết nối Interview Service.',
      );
    }
    if (!response.ok) {
      throw new BadGatewayException('Không thể tải video phỏng vấn.');
    }
    const contentType = response.headers.get('content-type') ?? 'video/webm';
    const contentDisposition = inline
      ? 'inline'
      : (response.headers.get('content-disposition') ??
        `attachment; filename="interview-${id}-${videoId}.webm"`);

    return {
      body: Buffer.from(await response.arrayBuffer()),
      contentType,
      contentDisposition,
    };
  }

  async pipeVideo(
    userId: string,
    id: string,
    videoId: string,
    inline: boolean,
    res: ExpressResponse,
  ): Promise<void> {
    const session = await this.findAuthorizedSession(userId, id);
    const serviceUrl = (
      process.env.INTERVIEW_SERVICE_URL ?? 'http://127.0.0.1:8010'
    ).replace(/\/$/, '');
    const systemKey =
      process.env.INTERVIEW_SYSTEM_API_KEY ?? 'dev-interview-system-key';

    let upstreamRes: Response;
    try {
      upstreamRes = await fetch(
        `${serviceUrl}/v1/internal/interviews/${session.interviewServiceId}/videos/${videoId}`,
        {
          headers: { 'X-Interview-System-Key': systemKey },
          signal: AbortSignal.timeout(60_000),
        },
      );
    } catch (error) {
      this.logger.error(`Video proxy stream failed: ${String(error)}`);
      throw new ServiceUnavailableException(
        'Không thể kết nối Interview Service.',
      );
    }

    if (!upstreamRes.ok) {
      throw new BadGatewayException('Không thể tải video phỏng vấn.');
    }

    const contentType = upstreamRes.headers.get('content-type') ?? 'video/webm';
    const contentDisposition = inline
      ? 'inline'
      : (upstreamRes.headers.get('content-disposition') ??
        `attachment; filename="interview-${id}-${videoId}.webm"`);
    const contentLength = upstreamRes.headers.get('content-length');

    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', contentDisposition);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, no-store');
    if (contentLength) {
      res.setHeader('Content-Length', contentLength);
    }

    if (!upstreamRes.body) {
      res.end();
      return;
    }

    const nodeStream = Readable.fromWeb(upstreamRes.body as any);
    nodeStream.pipe(res);
  }

  async getVideoPlayback(userId: string, id: string, videoId: string) {
    const session = await this.findAuthorizedSession(userId, id);
    const videos = Array.isArray(session.videos) ? session.videos : [];
    const video = videos.find(
      (item) =>
        typeof item === 'object' &&
        item !== null &&
        !Array.isArray(item) &&
        item.id === videoId,
    );
    if (!video) {
      throw new NotFoundException(
        'Không tìm thấy video trong kết quả phỏng vấn.',
      );
    }

    const serviceUrl = (
      process.env.INTERVIEW_SERVICE_URL ?? 'http://127.0.0.1:8010'
    ).replace(/\/$/, '');
    const systemKey =
      process.env.INTERVIEW_SYSTEM_API_KEY ?? 'dev-interview-system-key';
    let response: Response;
    try {
      response = await fetch(
        `${serviceUrl}/v1/internal/interviews/${session.interviewServiceId}/videos/${videoId}/playback`,
        {
          headers: { 'X-Interview-System-Key': systemKey },
          signal: AbortSignal.timeout(15_000),
        },
      );
    } catch (error) {
      this.logger.error(`Video playback URL request failed: ${String(error)}`);
      throw new ServiceUnavailableException(
        'Không thể kết nối Interview Service.',
      );
    }
    if (!response.ok) {
      throw new BadGatewayException('Không thể tạo đường dẫn phát video.');
    }

    const payload = (await response.json()) as {
      url?: unknown;
      expires_in?: unknown;
    };
    const url = typeof payload.url === 'string' ? payload.url : null;
    if (url) {
      let parsed: URL;
      try {
        parsed = new URL(url);
      } catch {
        throw new BadGatewayException('Đường dẫn phát video không hợp lệ.');
      }
      if (!['http:', 'https:'].includes(parsed.protocol)) {
        throw new BadGatewayException('Đường dẫn phát video không hợp lệ.');
      }
    }
    const expiresIn =
      typeof payload.expires_in === 'number' && payload.expires_in > 0
        ? Math.min(payload.expires_in, 3600)
        : 0;
    return { url, expiresIn };
  }

  async decideSession(
    userId: string,
    id: string,
    dto: DecideInterviewRoundDto,
  ) {
    const session = await this.findAuthorizedSession(userId, id);
    if (session.roundId && this.interviewProcessService) {
      return this.interviewProcessService.decide(userId, session.roundId, dto);
    }

    const passed = dto.decision === InterviewRoundDecision.PASSED;
    const decisionNote = dto.note?.trim();
    if (!passed && !decisionNote) {
      throw new BadRequestException(
        'Vui lòng nhập lý do trước khi từ chối ứng viên.',
      );
    }
    await this.prisma.$transaction(async (prisma) => {
      const app = await prisma.application.findUnique({
        where: { id: session.applicationId },
        select: { currentStage: true },
      });
      if (app) {
        const newStage = passed
          ? ApplicationStage.INTERVIEWED
          : ApplicationStage.REJECTED;
        if (
          app.currentStage !== newStage &&
          !canTransitionApplication(app.currentStage, newStage)
        ) {
          throw new ConflictException(
            `Không thể chuyển hồ sơ từ ${app.currentStage} sang ${newStage}.`,
          );
        }
        await prisma.application.update({
          where: { id: session.applicationId },
          data: {
            currentStage: newStage,
            hrDecision: hrDecisionForStage(newStage),
            hrNotes: decisionNote || undefined,
          },
        });
        await prisma.applicationStatusHistory.create({
          data: {
            applicationId: session.applicationId,
            previousStage: app.currentStage,
            newStage,
            changedByUserId: userId,
            note: `HR đánh giá phỏng vấn online AI: ${passed ? 'ĐẠT (Vượt qua)' : 'KHÔNG ĐẠT'}. Điểm: ${dto.score ?? 'N/A'}/100. ${dto.note ?? ''}`.trim(),
          },
        });
      }
    });

    return this.findOne(userId, id);
  }

  async receiveCallback(
    rawBody: Buffer | undefined,
    headers: CallbackHeaders,
    input: unknown,
  ) {
    if (!rawBody?.length) {
      throw new UnauthorizedException('Callback raw body không khả dụng.');
    }
    this.verifySignature(rawBody, headers);

    let rawInput = input;
    if (
      !rawInput ||
      (typeof rawInput === 'object' && Object.keys(rawInput).length === 0)
    ) {
      try {
        rawInput = JSON.parse(rawBody.toString('utf-8'));
      } catch {
        // ignore
      }
    }

    const parsed = aiInterviewCallbackSchema.safeParse(rawInput);
    if (!parsed.success) {
      this.logger.error(
        `Callback payload validation error: ${JSON.stringify(parsed.error.format())}`,
      );
      throw new ConflictException('Callback payload không hợp lệ.');
    }
    const event = parsed.data;
    if (headers.eventId !== event.event_id) {
      throw new UnauthorizedException('Callback event ID không khớp.');
    }

    const existingEvent = await this.prisma.aiInterviewCallbackEvent.findUnique(
      {
        where: { id: event.event_id },
        select: { id: true },
      },
    );
    if (existingEvent) {
      return { accepted: true, duplicate: true };
    }

    const session = await this.prisma.aiInterviewSession.findUnique({
      where: { interviewServiceId: event.data.interview_id },
      include: {
        round: { select: { id: true } },
        application: {
          select: {
            id: true,
            currentStage: true,
            job: {
              select: {
                id: true,
                title: true,
                recruiter: { select: { userId: true } },
              },
            },
          },
        },
      },
    });
    if (
      !session ||
      session.applicationId !== event.data.recruitment_application_id
    ) {
      throw new NotFoundException('Không tìm thấy AI interview tương ứng.');
    }

    await this.applySessionData(
      session,
      {
        status: event.data.status,
        started_at: event.data.started_at,
        completed_at: event.data.completed_at,
        occurred_at: event.occurred_at,
        termination_reason: event.data.termination_reason,
        transcript: event.data.transcript,
        videos: event.data.videos,
        security_events: event.data.security_events,
      },
      {
        eventId: event.event_id,
        eventType: event.event_type,
        payload: event,
      },
    );

    return { accepted: true, duplicate: false };
  }

  /**
   * Ask interview-service whether a candidate's mock room was ever started.
   * Returns null when the answer is unknown (service unreachable), so callers
   * never refund on stale local data.
   */
  async wasCandidateMockSessionUsed(
    userId: string,
    sessionId: string,
  ): Promise<boolean | null> {
    const session = await this.prisma.aiInterviewSession.findFirst({
      where: { id: sessionId, createdByUserId: userId, roundId: null },
      select: { interviewServiceId: true, startedAt: true, status: true },
    });
    if (!session) return null;
    if (
      session.startedAt ||
      (session.status !== AiInterviewStatus.CREATED && session.status !== AiInterviewStatus.EXPIRED)
    ) {
      return true;
    }
    const interviewServiceUrl = (
      process.env.INTERVIEW_SERVICE_URL ?? 'http://127.0.0.1:8010'
    ).replace(/\/$/, '');
    const systemKey =
      process.env.INTERVIEW_SYSTEM_API_KEY ?? 'dev-interview-system-key';
    try {
      const response = await fetch(
        `${interviewServiceUrl}/v1/internal/interviews/${session.interviewServiceId}/report`,
        {
          headers: { 'X-Interview-System-Key': systemKey },
          signal: AbortSignal.timeout(15_000),
        },
      );
      if (!response.ok) return null;
      const report = (await response.json()) as {
        status?: string;
        started_at?: string | null;
      };
      return Boolean(report.started_at) || ['IN_PROGRESS', 'COMPLETED', 'TERMINATED'].includes(report.status ?? '');
    } catch (error) {
      this.logger.warn(
        `Could not check mock session ${sessionId} before refund: ${String(error)}`,
      );
      return null;
    }
  }

  private async reconcileSessionWithService(session: {
    id: string;
    interviewServiceId: string;
    status: AiInterviewStatus;
  }) {
    if (session.status === AiInterviewStatus.COMPLETED) {
      return;
    }

    const interviewServiceUrl = (
      process.env.INTERVIEW_SERVICE_URL ?? 'http://127.0.0.1:8010'
    ).replace(/\/$/, '');
    const systemKey =
      process.env.INTERVIEW_SYSTEM_API_KEY ?? 'dev-interview-system-key';

    let response: Response;
    try {
      response = await fetch(
        `${interviewServiceUrl}/v1/internal/interviews/${session.interviewServiceId}/report`,
        {
          headers: { 'X-Interview-System-Key': systemKey },
          signal: AbortSignal.timeout(15_000),
        },
      );
    } catch (error) {
      this.logger.warn(
        `Failed to fetch interview report during sync for session ${session.id}: ${String(error)}`,
      );
      return;
    }

    if (!response.ok) {
      this.logger.warn(
        `Interview report returned ${response.status} during sync for session ${session.id}`,
      );
      return;
    }

    const report = (await response.json()) as {
      status?: string;
      started_at?: string | null;
      completed_at?: string | null;
      termination_reason?: string | null;
      transcript?: unknown;
      videos?: unknown;
      security_events?: unknown;
    };

    if (
      report.status &&
      ['COMPLETED', 'TERMINATED', 'EXPIRED'].includes(report.status)
    ) {
      const fullSession = await this.prisma.aiInterviewSession.findUnique({
        where: { id: session.id },
        include: {
          round: { select: { id: true } },
          application: {
            select: {
              id: true,
              currentStage: true,
              job: {
                select: {
                  id: true,
                  title: true,
                  recruiter: { select: { userId: true } },
                },
              },
            },
          },
        },
      });

      if (fullSession) {
        await this.applySessionData(fullSession, {
          status: report.status as any,
          started_at: report.started_at,
          completed_at: report.completed_at,
          termination_reason: report.termination_reason,
          transcript: report.transcript,
          videos: report.videos,
          security_events: report.security_events,
        });
      }
    }
  }

  private async applySessionData(
    session: {
      id: string;
      roundId: string | null;
      applicationId: string;
      status: AiInterviewStatus;
      application: {
        id: string;
        currentStage: ApplicationStage;
        job: {
          id: string;
          title: string;
          recruiter: { userId: string | null } | null;
        };
      };
    },
    data: {
      status: 'COMPLETED' | 'TERMINATED' | 'EXPIRED' | AiInterviewStatus;
      started_at?: string | null;
      completed_at?: string | null;
      occurred_at?: string | null;
      termination_reason?: string | null;
      transcript?: unknown;
      videos?: unknown;
      security_events?: unknown;
    },
    callbackEvent?: {
      eventId: string;
      eventType: string;
      payload: unknown;
    },
  ) {
    const status =
      this.mapStatus(data.status as any) ?? (data.status as AiInterviewStatus);
    let applied: boolean;
    try {
      applied = await this.prisma.$transaction(async (prisma) => {
        if (callbackEvent) {
          await prisma.aiInterviewCallbackEvent.create({
            data: {
              id: callbackEvent.eventId,
              aiInterviewSessionId: session.id,
              eventType: callbackEvent.eventType,
              payload: callbackEvent.payload as any,
            },
          });
        }

        const updated = await prisma.aiInterviewSession.updateMany({
          where: {
            id: session.id,
            status: { not: AiInterviewStatus.COMPLETED },
          },
          data: {
            status,
            startedAt: data.started_at ? new Date(data.started_at) : undefined,
            completedAt: data.completed_at
              ? new Date(data.completed_at)
              : data.occurred_at
                ? new Date(data.occurred_at)
                : new Date(),
            terminationReason: data.termination_reason,
            transcript: data.transcript as any,
            videos: data.videos as any,
            securityEvents: data.security_events as any,
          },
        });

        if (updated.count === 0) {
          if (status === AiInterviewStatus.COMPLETED && data.videos !== undefined) {
            await prisma.aiInterviewSession.update({
              where: { id: session.id },
              data: { videos: data.videos as any },
            });
          }
          return false;
        }

        if (session.roundId) {
          await prisma.interviewRound.update({
            where: { id: session.roundId },
            data: {
              status:
                status === AiInterviewStatus.COMPLETED
                  ? InterviewRoundStatus.AWAITING_REVIEW
                  : status === AiInterviewStatus.EXPIRED
                    ? InterviewRoundStatus.EXPIRED
                    : InterviewRoundStatus.CANCELLED,
            },
          });
        }

        const isMock = !session.roundId && Boolean((session as any).config?.isMock);

        if (
          !session.roundId &&
          !isMock &&
          status === AiInterviewStatus.COMPLETED
        ) {
          await prisma.applicationStatusHistory.create({
            data: {
              applicationId: session.applicationId,
              previousStage: session.application.currentStage,
              newStage: session.application.currentStage,
              changedByUserId: null,
              note: 'Ứng viên đã hoàn thành phỏng vấn online với AI và đang chờ HR đánh giá.',
            },
          });
        }
        return true;
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        return;
      }
      throw error;
    }

    const isMock = !session.roundId && Boolean((session as any).config?.isMock);
    const recruiterUserId = session.application.job.recruiter?.userId;
    if (!isMock && recruiterUserId && applied) {
      const isCompleted = status === AiInterviewStatus.COMPLETED;
      await this.notificationsService.createNotification({
        recipientUserId: recruiterUserId,
        applicationId: session.applicationId,
        type: isCompleted
          ? NotificationType.APPLICATION_STATUS_CHANGED
          : NotificationType.SYSTEM_ALERT,
        title: isCompleted
          ? 'Ứng viên đã hoàn thành phỏng vấn AI'
          : 'Cuộc phỏng vấn AI đã kết thúc',
        message: isCompleted
          ? `Kết quả phỏng vấn AI cho vị trí ${session.application.job.title} đã sẵn sàng để xem.`
          : `Cuộc phỏng vấn AI cho vị trí ${session.application.job.title} kết thúc với trạng thái ${status}.`,
        payload: {
          applicationId: session.applicationId,
          jobId: session.application.job.id,
          jobTitle: session.application.job.title,
          aiInterviewSessionId: session.id,
          status,
        },
      });
    }
  }

  private verifySignature(rawBody: Buffer, headers: CallbackHeaders) {
    const timestamp = headers.timestamp;
    const supplied = headers.signature;
    if (!timestamp || !supplied?.startsWith('v1=')) {
      throw new UnauthorizedException('Thiếu chữ ký callback.');
    }
    const timestampNumber = Number(timestamp);
    const toleranceSeconds = Number(
      process.env.INTERVIEW_CALLBACK_TOLERANCE_SECONDS ?? '300',
    );
    if (
      !Number.isFinite(timestampNumber) ||
      Math.abs(Date.now() / 1000 - timestampNumber) > toleranceSeconds
    ) {
      throw new UnauthorizedException('Callback timestamp không hợp lệ.');
    }
    const secret =
      process.env.INTERVIEW_CALLBACK_SECRET ?? 'dev-callback-secret';
    const expected = createHmac('sha256', secret)
      .update(timestamp)
      .update('.')
      .update(rawBody)
      .digest();
    const receivedHex = supplied.slice(3);
    if (!/^[a-f0-9]{64}$/i.test(receivedHex)) {
      throw new UnauthorizedException('Chữ ký callback không hợp lệ.');
    }
    const received = Buffer.from(receivedHex, 'hex');
    if (
      received.length !== expected.length ||
      !timingSafeEqual(received, expected)
    ) {
      throw new UnauthorizedException('Chữ ký callback không hợp lệ.');
    }
  }

  private async findAuthorizedSession(userId: string, id: string) {
    const scope = await this.accessService.recruiterApplicationWhere(userId);
    const session = await this.prisma.aiInterviewSession.findFirst({
      where: { id, application: scope },
    });
    if (!session) {
      throw new NotFoundException('Không tìm thấy cuộc phỏng vấn AI.');
    }
    return session;
  }

  private mapStatus(status: AiInterviewCallback['data']['status']) {
    return {
      COMPLETED: AiInterviewStatus.COMPLETED,
      TERMINATED: AiInterviewStatus.TERMINATED,
      EXPIRED: AiInterviewStatus.EXPIRED,
    }[status];
  }

  private serializeSession<T extends { launchUrl: string }>(session: T) {
    return session;
  }
}
