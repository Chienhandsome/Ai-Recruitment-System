import {
  ForbiddenException,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  Optional,
} from '@nestjs/common';
import {
  JobCloseReason,
  JobStatus,
  PackageAudience,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { BillingClient } from '../../infrastructure/billing/billing.client';
import {
  BILLING_ROUTING_KEYS,
  type EntitlementChangedV1,
  type QuotaField,
} from '../../infrastructure/billing/billing-contracts';
import { RabbitMQService } from '../../infrastructure/rabbitmq/rabbitmq.service';
import {
  ActiveJobQuotaExceededError,
  ApplicantCapReachedError,
  EntitlementFeatures,
  MonthlyJobCreateQuotaExceededError,
  PackageFeatureDeniedError,
  QuotaExceededError,
  USAGE_FEATURES,
  vietnamMonthWindow,
} from './billing.types';

const FEATURE_CACHE_TTL_MS = 15_000;
const ENTITLEMENT_CHANGED_QUEUE = 'core.billing.entitlement-changed';

/**
 * Core-side facade over billing-service. Public method names are unchanged, so
 * the ~10 modules calling it did not change.
 *
 * - Entitlement STATE (features, remaining quota, usage log) lives in
 *   billing-service and is read over its internal API (cached 15s, dropped on
 *   billing.entitlement.changed.v1).
 * - Rules that need core data (job quotas, applicant caps) stay here because
 *   jobs and applications are core data.
 */
@Injectable()
export class EntitlementsService implements OnApplicationBootstrap {
  private readonly logger = new Logger(EntitlementsService.name);
  private readonly cache = new Map<
    string,
    { value: EntitlementFeatures; expiresAt: number }
  >();

  constructor(
    private readonly prisma: PrismaService,
    private readonly billing: BillingClient,
    @Optional() private readonly rabbit?: RabbitMQService,
  ) {}

  async onApplicationBootstrap() {
    await this.rabbit?.subscribe(
      ENTITLEMENT_CHANGED_QUEUE,
      [BILLING_ROUTING_KEYS.ENTITLEMENT_CHANGED],
      // eslint-disable-next-line @typescript-eslint/require-await -- handler contract is async
      async (message) => {
        const event = message as Partial<EntitlementChangedV1>;
        if (typeof event?.userId === 'string') this.invalidate(event.userId);
      },
    );
  }

  /** Drop cached features for a user (both audiences). */
  invalidate(userId: string) {
    this.cache.delete(`${userId}:${PackageAudience.EMPLOYER}`);
    this.cache.delete(`${userId}:${PackageAudience.CANDIDATE}`);
  }

  /** Highest paid active entitlement for audience, else virtual Free. */
  async getEffectiveEntitlement(
    userId: string,
    audience: PackageAudience,
  ): Promise<EntitlementFeatures> {
    const key = `${userId}:${audience}`;
    const now = Date.now();
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > now) return cached.value;

    const raw = await this.billing.getEffectiveEntitlement(userId, audience);
    // JSON turns dates into strings; callers compare endsAt with Date objects.
    const value: EntitlementFeatures = {
      ...raw,
      startsAt: raw.startsAt ? new Date(raw.startsAt) : null,
      endsAt: raw.endsAt ? new Date(raw.endsAt) : null,
    };

    if (this.cache.size > 5000) {
      for (const [k, entry] of this.cache)
        if (entry.expiresAt <= now) this.cache.delete(k);
    }
    this.cache.set(key, { value, expiresAt: now + FEATURE_CACHE_TTL_MS });
    return value;
  }

  async getEntitlementStatus(userId: string, audience: PackageAudience) {
    const features = await this.getEffectiveEntitlement(userId, audience);
    const activeJobs =
      audience === PackageAudience.EMPLOYER
        ? await this.countActiveJobs(userId)
        : 0;
    const jobsCreatedThisMonth =
      audience === PackageAudience.EMPLOYER
        ? await this.countJobsCreatedThisMonth(userId)
        : 0;
    const monthlyLimit = features.monthlyJobCreateLimit;

    return {
      ...features,
      activeJobCount: activeJobs,
      jobsCreatedThisMonth,
      monthlyJobCreateRemaining:
        monthlyLimit === null
          ? null
          : Math.max(0, monthlyLimit - jobsCreatedThisMonth),
      canCreateMoreJobs:
        audience !== PackageAudience.EMPLOYER ||
        monthlyLimit === null ||
        jobsCreatedThisMonth < monthlyLimit,
      canPublishMoreJobs:
        features.maxActiveJobs === null || activeJobs < features.maxActiveJobs,
    };
  }

  /** Quota scope: single recruiter only (not company-wide). */
  async countActiveJobs(userId: string) {
    const recruiter = await this.prisma.recruiterProfile.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!recruiter) return 0;

    return this.prisma.jobPosting.count({
      where: { status: JobStatus.PUBLISHED, recruiterId: recruiter.id },
    });
  }

  async countJobsCreatedThisMonth(userId: string, now = new Date()) {
    const recruiter = await this.prisma.recruiterProfile.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!recruiter) return 0;

    const { start, end } = vietnamMonthWindow(now);
    return this.prisma.jobPosting.count({
      where: { recruiterId: recruiter.id, createdAt: { gte: start, lt: end } },
    });
  }

  async assertCanCreateJob(userId: string) {
    const features = await this.getEffectiveEntitlement(
      userId,
      PackageAudience.EMPLOYER,
    );
    if (features.monthlyJobCreateLimit === null) return features;

    const createdThisMonth = await this.countJobsCreatedThisMonth(userId);
    if (createdThisMonth >= features.monthlyJobCreateLimit) {
      throw new ForbiddenException(
        new MonthlyJobCreateQuotaExceededError(
          features.monthlyJobCreateLimit,
          createdThisMonth,
        ).message,
      );
    }
    return features;
  }

  async assertCanPublishJob(userId: string, jobIdBeingPublished?: string) {
    const features = await this.getEffectiveEntitlement(
      userId,
      PackageAudience.EMPLOYER,
    );

    const recruiter = await this.prisma.recruiterProfile.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!recruiter) {
      throw new ForbiddenException('User is not a valid recruiter');
    }

    if (jobIdBeingPublished && features.maxApplicantsPerJob != null) {
      const applicantCount = await this.prisma.application.count({
        where: { jobId: jobIdBeingPublished },
      });
      if (applicantCount >= features.maxApplicantsPerJob) {
        throw new ForbiddenException(
          new ApplicantCapReachedError(
            features.maxApplicantsPerJob,
            applicantCount,
          ).message,
        );
      }
    }

    if (features.maxActiveJobs === null) return features;

    const where: Prisma.JobPostingWhereInput = {
      status: JobStatus.PUBLISHED,
      recruiterId: recruiter.id,
      ...(jobIdBeingPublished ? { NOT: { id: jobIdBeingPublished } } : {}),
    };

    const currentActiveJobs = await this.prisma.jobPosting.count({ where });
    if (currentActiveJobs >= features.maxActiveJobs) {
      throw new ForbiddenException(
        new ActiveJobQuotaExceededError(
          features.maxActiveJobs,
          currentActiveJobs,
        ).message,
      );
    }
    return features;
  }

  /** Resolve applicant cap for a job from the owning recruiter's entitlement. */
  async getApplicantCapForJobOwner(recruiterUserId: string) {
    const features = await this.getEffectiveEntitlement(
      recruiterUserId,
      PackageAudience.EMPLOYER,
    );
    return features.maxApplicantsPerJob;
  }

  /** After a successful apply: if Free cap reached, hide job from candidates (PAUSED). */
  async hideJobIfApplicantCapReached(jobId: string, recruiterUserId: string) {
    const cap = await this.getApplicantCapForJobOwner(recruiterUserId);
    if (cap == null) return null;

    const count = await this.prisma.application.count({ where: { jobId } });
    if (count < cap) return null;

    return this.prisma.jobPosting.update({
      where: { id: jobId },
      data: {
        status: JobStatus.PAUSED,
        closeReason: JobCloseReason.APPLICANT_CAP_REACHED,
      },
      select: { id: true, status: true, closeReason: true, title: true },
    });
  }

  async assertEmployerFeature(
    userId: string,
    feature: keyof Pick<
      EntitlementFeatures,
      'aiRanking' | 'advancedFilters' | 'recruitmentStats' | 'talentPoolAccess'
    >,
    requiredPackageLabel: string,
  ) {
    const entitlement = await this.getEffectiveEntitlement(
      userId,
      PackageAudience.EMPLOYER,
    );
    if (!entitlement[feature]) {
      throw new ForbiddenException(
        new PackageFeatureDeniedError(feature, requiredPackageLabel).message,
      );
    }
    return entitlement;
  }

  async assertAiRanking(userId: string) {
    return this.assertEmployerFeature(userId, 'aiRanking', 'HR Free hoặc Pro');
  }

  async assertAdvancedFilters(userId: string) {
    return this.assertEmployerFeature(userId, 'advancedFilters', 'HR Pro');
  }

  async assertRecruitmentStats(userId: string) {
    return this.assertEmployerFeature(userId, 'recruitmentStats', 'HR Pro');
  }

  async assertTalentPool(userId: string) {
    return this.assertEmployerFeature(userId, 'talentPoolAccess', 'HR Pro');
  }

  async assertCandidateJdFit(userId: string) {
    const entitlement = await this.getEffectiveEntitlement(
      userId,
      PackageAudience.CANDIDATE,
    );
    if (!entitlement.jdFitAnalysis) {
      throw new ForbiddenException(
        new PackageFeatureDeniedError(
          'jdFitAnalysis',
          'CANDIDATE Pro hoặc Premium',
        ).message,
      );
    }
    if ((entitlement.jdFitRemaining ?? 0) <= 0) {
      throw new ForbiddenException(
        new QuotaExceededError(USAGE_FEATURES.JD_FIT_ANALYSIS).message,
      );
    }
    return entitlement;
  }

  async assertCandidateMockInterview(userId: string) {
    const entitlement = await this.getEffectiveEntitlement(
      userId,
      PackageAudience.CANDIDATE,
    );
    if (!entitlement.aiMockInterview) {
      throw new ForbiddenException(
        new PackageFeatureDeniedError('aiMockInterview', 'CANDIDATE Premium')
          .message,
      );
    }
    if ((entitlement.mockInterviewRemaining ?? 0) <= 0) {
      throw new ForbiddenException(
        new QuotaExceededError(USAGE_FEATURES.AI_MOCK_INTERVIEW).message,
      );
    }
    return entitlement;
  }

  /** Idempotent quota consume in billing-service (same requestId -> reused). */
  async consumeQuotaAtomically(params: {
    userId: string;
    audience: PackageAudience;
    featureCode: string;
    requestId: string;
    quotaField: QuotaField;
    refType?: string;
    refId?: string;
    requireTalentPoolAccess?: boolean;
  }) {
    try {
      return await this.billing.consumeQuota(params);
    } finally {
      this.invalidate(params.userId);
    }
  }

  async refundQuotaForRequest(params: {
    userId: string;
    requestId: string;
    quotaField: QuotaField;
  }) {
    try {
      await this.billing.refundQuota(params);
    } finally {
      this.invalidate(params.userId);
    }
  }

  findUsageByRequestId(userId: string, requestId: string) {
    return this.billing.findUsage(userId, requestId);
  }
}
