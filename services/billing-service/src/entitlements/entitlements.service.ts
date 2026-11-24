import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { EntitlementStatus, PackageAudience, Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { CoreClient } from '../core-client/core.client';
import {
  QUOTA_FIELDS,
  type EntitlementChangedV1,
  type QuotaCreditRequestedV1,
  type QuotaField,
} from '../contracts/billing-contracts';
import {
  EntitlementFeatures,
  PACKAGE_CODES,
  PackageFeatureDeniedError,
  PackageFeaturesSnapshot,
  QuotaExceededError,
  UsageFeatureCode,
  freeCodeForAudience,
  snapshotFromPackage,
  tierRank,
} from '../billing/billing.types';

const packageSelect = {
  id: true,
  code: true,
  name: true,
  audience: true,
  maxActiveJobs: true,
  monthlyJobCreateLimit: true,
  maxApplicantsPerJob: true,
  cvUnlockQuota: true,
  aiRanking: true,
  advancedFilters: true,
  recruitmentStats: true,
  talentPoolAccess: true,
  jobSeekingAccess: true,
  jdFitAnalysis: true,
  cvImproveSuggestions: true,
  jdFitQuota: true,
  aiMockInterview: true,
  mockInterviewQuota: true,
  durationDays: true,
  priceVnd: true,
} satisfies Prisma.ServicePackageSelect;

type EntitlementRow = {
  id: string;
  maxActiveJobs: number | null;
  monthlyJobCreateLimit: number | null;
  maxApplicantsPerJob: number | null;
  cvUnlockRemaining: number;
  aiRanking: boolean;
  advancedFilters: boolean;
  recruitmentStats: boolean;
  talentPoolAccess: boolean;
  jobSeekingAccess: boolean;
  jdFitAnalysis: boolean;
  cvImproveSuggestions: boolean;
  jdFitRemaining: number;
  aiMockInterview: boolean;
  mockInterviewRemaining: number;
  startsAt: Date;
  endsAt: Date | null;
  package: { code: string; name: string };
};

type ChangePublisher = (event: Omit<EntitlementChangedV1, 'occurredAt'>) => Promise<void>;

/**
 * Entitlement STATE (owned by billing). Business rules that also need core data
 * (job quotas, applicant caps) stay in core and call getEffectiveEntitlement.
 */
@Injectable()
export class EntitlementsService {
  private readonly logger = new Logger(EntitlementsService.name);
  private publishChange: ChangePublisher = async () => undefined;

  constructor(
    private readonly prisma: PrismaService,
    private readonly core: CoreClient,
  ) {}

  setChangePublisher(publisher: ChangePublisher) {
    this.publishChange = publisher;
  }

  notifyChanged(userId: string, audience: PackageAudience, reason: EntitlementChangedV1['reason']) {
    void this.publishChange({ userId, audience, reason });
  }

  async expireStaleEntitlements(userId: string) {
    await this.prisma.packageEntitlement.updateMany({
      where: { userId, status: EntitlementStatus.ACTIVE, endsAt: { lte: new Date() } },
      data: { status: EntitlementStatus.EXPIRED },
    });
  }

  /** Highest paid active entitlement for audience, else virtual Free (no DB row). */
  async getEffectiveEntitlement(
    userId: string,
    audience: PackageAudience,
  ): Promise<EntitlementFeatures> {
    await this.expireStaleEntitlements(userId);

    const active = await this.prisma.packageEntitlement.findMany({
      where: {
        userId,
        status: EntitlementStatus.ACTIVE,
        startsAt: { lte: new Date() },
        package: { audience },
        OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }],
      },
      include: { package: { select: packageSelect } },
      orderBy: { startsAt: 'desc' },
    });

    const paid = active.filter(
      (row) =>
        row.package.code !== PACKAGE_CODES.HR_FREE &&
        row.package.code !== PACKAGE_CODES.CANDIDATE_FREE,
    );

    if (paid.length > 0) {
      const best = [...paid].sort(
        (a, b) => tierRank(b.package.code) - tierRank(a.package.code),
      )[0];
      return this.toFeatures(best, audience, false);
    }

    return this.virtualFreeEntitlement(audience);
  }

  /** Same response shape as before the split; job counts come from core. */
  async getEntitlementStatus(userId: string, audience: PackageAudience) {
    const features = await this.getEffectiveEntitlement(userId, audience);
    let activeJobs = 0;
    let jobsCreatedThisMonth = 0;
    if (audience === PackageAudience.EMPLOYER) {
      const context = await this.core.getBillingContext(userId, { fresh: true });
      activeJobs = context.activeJobCount;
      jobsCreatedThisMonth = context.jobsCreatedThisMonth;
    }
    const monthlyLimit = features.monthlyJobCreateLimit;
    const canCreateMoreJobs =
      audience !== PackageAudience.EMPLOYER ||
      monthlyLimit === null ||
      jobsCreatedThisMonth < monthlyLimit;

    return {
      ...features,
      activeJobCount: activeJobs,
      jobsCreatedThisMonth,
      monthlyJobCreateRemaining:
        monthlyLimit === null ? null : Math.max(0, monthlyLimit - jobsCreatedThisMonth),
      canCreateMoreJobs,
      canPublishMoreJobs:
        features.maxActiveJobs === null || activeJobs < features.maxActiveJobs,
      disclaimer:
        'AI chỉ hỗ trợ đánh giá và gợi ý. Quyết định cuối cùng thuộc về người dùng. Hệ thống không cam kết tuyển được người hay đậu phỏng vấn.',
    };
  }

  /** Idempotent quota consume. Returns existing usage when requestId already seen. */
  async consumeQuotaAtomically(params: {
    userId: string;
    audience: PackageAudience;
    featureCode: UsageFeatureCode | string;
    requestId: string;
    quotaField: QuotaField;
    refType?: string;
    refId?: string;
    /** Extra guard for talent-pool unlocks: entitlement must still grant this flag. */
    requireTalentPoolAccess?: boolean;
  }) {
    this.assertQuotaField(params.quotaField);
    const existing = await this.findUsageByRequestId(params.userId, params.requestId);
    // A REFUNDED usage means the earlier attempt failed and was given back:
    // a retry with the same requestId must be charged again, not served free.
    if (existing && existing.status !== 'REFUNDED') {
      return { reused: true as const, usage: existing };
    }

    const entitlement = await this.getEffectiveEntitlement(params.userId, params.audience);
    if (!entitlement.entitlementId || entitlement.isVirtualFree) {
      throw new ForbiddenException(
        new PackageFeatureDeniedError(params.featureCode, 'gói trả phí còn hiệu lực').message,
      );
    }

    try {
      const now = new Date();
      const usage = await this.prisma.$transaction(async (tx) => {
        const updated = await tx.packageEntitlement.updateMany({
          where: {
            id: entitlement.entitlementId!,
            status: EntitlementStatus.ACTIVE,
            [params.quotaField]: { gt: 0 },
            ...(params.requireTalentPoolAccess
              ? { talentPoolAccess: true, startsAt: { lte: now }, endsAt: { gt: now } }
              : {}),
          },
          data: { [params.quotaField]: { decrement: 1 } },
        });
        if (updated.count === 0) {
          throw new ForbiddenException(new QuotaExceededError(params.featureCode).message);
        }

        if (existing) {
          // Re-charge a refunded request; status guard prevents a double re-charge.
          const recharged = await tx.packageUsageLog.updateMany({
            where: { id: existing.id, status: 'REFUNDED' },
            data: { status: 'CONSUMED', entitlementId: entitlement.entitlementId! },
          });
          if (recharged.count === 0) {
            throw new Prisma.PrismaClientKnownRequestError('usage already re-charged', {
              code: 'P2002',
              clientVersion: Prisma.prismaVersion.client,
            });
          }
          return tx.packageUsageLog.findUniqueOrThrow({ where: { id: existing.id } });
        }

        return tx.packageUsageLog.create({
          data: {
            userId: params.userId,
            entitlementId: entitlement.entitlementId!,
            featureCode: params.featureCode,
            requestId: params.requestId,
            refType: params.refType,
            refId: params.refId,
            status: 'CONSUMED',
          },
        });
      });

      this.notifyChanged(params.userId, params.audience, 'CONSUMED');
      return { reused: false as const, usage };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const again = await this.findUsageByRequestId(params.userId, params.requestId);
        if (again) return { reused: true as const, usage: again };
      }
      throw error;
    }
  }

  async refundQuotaForRequest(params: {
    userId: string;
    requestId: string;
    quotaField: QuotaField;
  }) {
    this.assertQuotaField(params.quotaField);
    const refunded = await this.prisma.$transaction(async (tx) => {
      const usage = await tx.packageUsageLog.findUnique({
        where: { userId_requestId: { userId: params.userId, requestId: params.requestId } },
        include: { entitlement: { select: { package: { select: { audience: true } } } } },
      });
      if (!usage || usage.status === 'REFUNDED') return null;

      await tx.packageEntitlement.update({
        where: { id: usage.entitlementId },
        data: { [params.quotaField]: { increment: 1 } },
      });
      await tx.packageUsageLog.update({
        where: { id: usage.id },
        data: { status: 'REFUNDED' },
      });
      return { audience: usage.entitlement?.package?.audience ?? null };
    });
    if (refunded?.audience) this.notifyChanged(params.userId, refunded.audience, 'REFUNDED');
    return { refunded: Boolean(refunded) };
  }

  findUsageByRequestId(userId: string, requestId: string) {
    return this.prisma.packageUsageLog.findUnique({
      where: { userId_requestId: { userId, requestId } },
    });
  }

  /**
   * Give quota back (e.g. approved warranty claim). Idempotent on requestId.
   * Applies to the current ACTIVE, unexpired PAID entitlement; skipped if none.
   */
  async creditQuota(command: QuotaCreditRequestedV1) {
    if (!command?.userId || !command.requestId || !command.featureCode) {
      throw new Error('Invalid billing.quota.credit.requested.v1 payload');
    }
    this.assertQuotaField(command.quotaField);
    const audience =
      command.audience === 'CANDIDATE' ? PackageAudience.CANDIDATE : PackageAudience.EMPLOYER;
    const amount = Math.max(1, Math.floor(Number(command.amount) || 1));

    if (await this.findUsageByRequestId(command.userId, command.requestId)) {
      this.logger.debug(`Duplicate credit ignored: ${command.requestId}`);
      return { credited: false, reason: 'DUPLICATE' as const };
    }

    const now = new Date();
    try {
      const credited = await this.prisma.$transaction(async (tx) => {
        const entitlement = await tx.packageEntitlement.findFirst({
          where: {
            userId: command.userId,
            status: EntitlementStatus.ACTIVE,
            endsAt: { gt: now },
            package: {
              audience,
              code: { notIn: [PACKAGE_CODES.HR_FREE, PACKAGE_CODES.CANDIDATE_FREE] },
            },
          },
          orderBy: { createdAt: 'desc' },
        });
        if (!entitlement) return false;

        await tx.packageEntitlement.update({
          where: { id: entitlement.id },
          data: { [command.quotaField]: { increment: amount } },
        });
        await tx.packageUsageLog.create({
          data: {
            userId: command.userId,
            entitlementId: entitlement.id,
            featureCode: command.featureCode,
            requestId: command.requestId,
            refType: command.refType ?? null,
            refId: command.refId ?? null,
            status: 'REFUNDED',
          },
        });
        return true;
      });

      if (credited) {
        this.notifyChanged(command.userId, audience, 'CREDITED');
      } else {
        this.logger.warn(`No active paid entitlement to credit for ${command.requestId}`);
      }
      return { credited, reason: credited ? ('APPLIED' as const) : ('NO_ACTIVE_ENTITLEMENT' as const) };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return { credited: false, reason: 'DUPLICATE' as const };
      }
      throw error;
    }
  }

  /**
   * Activate paid package. Entitlement is always per-user (recruiter), not company.
   * When `tx` is omitted, runs expire+create inside its own Prisma transaction.
   */
  async activateFromPaidOrder(params: {
    userId: string;
    packageId: string;
    orderId: string;
    audience: PackageAudience;
    featuresSnapshot?: PackageFeaturesSnapshot;
    durationDaysSnapshot?: number | null;
    tx?: Prisma.TransactionClient;
  }) {
    const runActivation = async (client: Prisma.TransactionClient) => {
      // Idempotent: webhook + check-status may both try to activate the same order.
      const existingForOrder = await client.packageEntitlement.findUnique({
        where: { orderId: params.orderId },
        include: { package: { select: packageSelect } },
      });
      if (existingForOrder) {
        return existingForOrder;
      }

      const pkg = await client.servicePackage.findFirst({
        where: { id: params.packageId, audience: params.audience },
        select: packageSelect,
      });
      if (!pkg) {
        throw new BadRequestException('Gói dịch vụ không hợp lệ.');
      }
      if (
        pkg.code === PACKAGE_CODES.HR_FREE ||
        pkg.code === PACKAGE_CODES.CANDIDATE_FREE ||
        pkg.priceVnd <= 0
      ) {
        throw new BadRequestException('Không thể thanh toán gói Free.');
      }

      const durationDays = params.durationDaysSnapshot ?? pkg.durationDays ?? null;
      if (!durationDays || durationDays <= 0) {
        throw new BadRequestException('Gói trả phí phải có thời hạn.');
      }

      const snapshot = params.featuresSnapshot ?? snapshotFromPackage(pkg);
      const startsAt = new Date();
      const endsAt = new Date(startsAt);
      endsAt.setDate(endsAt.getDate() + durationDays);

      const paidPackageFilter = {
        audience: params.audience,
        code: { notIn: [PACKAGE_CODES.HR_FREE, PACKAGE_CODES.CANDIDATE_FREE] },
      };

      const activePriorList = await client.packageEntitlement.findMany({
        where: {
          userId: params.userId,
          status: EntitlementStatus.ACTIVE,
          endsAt: { gt: startsAt },
          package: paidPackageFilter,
        },
        select: { cvUnlockRemaining: true, jdFitRemaining: true, mockInterviewRemaining: true },
      });

      const carry = (field: 'cvUnlockRemaining' | 'jdFitRemaining' | 'mockInterviewRemaining') =>
        activePriorList.reduce((sum, item) => sum + Math.max(0, item[field] ?? 0), 0);

      await client.packageEntitlement.updateMany({
        where: {
          userId: params.userId,
          status: EntitlementStatus.ACTIVE,
          package: paidPackageFilter,
        },
        data: { status: EntitlementStatus.EXPIRED },
      });

      return client.packageEntitlement.create({
        data: {
          userId: params.userId,
          companyId: null,
          packageId: pkg.id,
          orderId: params.orderId,
          status: EntitlementStatus.ACTIVE,
          startsAt,
          endsAt,
          maxActiveJobs: snapshot.maxActiveJobs,
          monthlyJobCreateLimit: snapshot.monthlyJobCreateLimit ?? null,
          maxApplicantsPerJob: snapshot.maxApplicantsPerJob ?? null,
          cvUnlockRemaining: (snapshot.cvUnlockQuota ?? 0) + carry('cvUnlockRemaining'),
          aiRanking: snapshot.aiRanking,
          advancedFilters: snapshot.advancedFilters,
          recruitmentStats: snapshot.recruitmentStats,
          talentPoolAccess: snapshot.talentPoolAccess,
          jobSeekingAccess: snapshot.jobSeekingAccess ?? pkg.jobSeekingAccess,
          jdFitAnalysis: snapshot.jdFitAnalysis,
          cvImproveSuggestions: snapshot.cvImproveSuggestions,
          jdFitRemaining: (snapshot.jdFitQuota ?? 0) + carry('jdFitRemaining'),
          aiMockInterview: snapshot.aiMockInterview,
          mockInterviewRemaining:
            (snapshot.mockInterviewQuota ?? 0) + carry('mockInterviewRemaining'),
        },
        include: { package: { select: packageSelect } },
      });
    };

    try {
      if (params.tx) {
        return await runActivation(params.tx);
      }
      const created = await this.prisma.$transaction(async (innerTx) => runActivation(innerTx));
      this.notifyChanged(params.userId, params.audience, 'ACTIVATED');
      return created;
    } catch (err) {
      // Concurrent activate for the same orderId (P2002).
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const raced = await this.prisma.packageEntitlement.findUnique({
          where: { orderId: params.orderId },
          include: { package: { select: packageSelect } },
        });
        if (raced) return raced;
      }
      throw err;
    }
  }

  private assertQuotaField(field: string): asserts field is QuotaField {
    if (!QUOTA_FIELDS.includes(field as QuotaField)) {
      throw new BadRequestException(`Unknown quota field '${field}'.`);
    }
  }

  private async virtualFreeEntitlement(audience: PackageAudience): Promise<EntitlementFeatures> {
    const code = freeCodeForAudience(audience);
    const freePackage = await this.prisma.servicePackage.findUnique({
      where: { code },
      select: packageSelect,
    });
    if (!freePackage) {
      return {
        audience,
        packageCode: code,
        packageName: audience === PackageAudience.CANDIDATE ? 'Candidate Free' : 'HR Free',
        entitlementId: null,
        isVirtualFree: true,
        maxActiveJobs: null,
        monthlyJobCreateLimit: audience === PackageAudience.EMPLOYER ? 3 : null,
        maxApplicantsPerJob: audience === PackageAudience.EMPLOYER ? 100 : null,
        cvUnlockRemaining: 0,
        aiRanking: audience === PackageAudience.EMPLOYER,
        advancedFilters: false,
        recruitmentStats: false,
        talentPoolAccess: false,
        jobSeekingAccess: false,
        jdFitAnalysis: false,
        cvImproveSuggestions: false,
        jdFitRemaining: 0,
        aiMockInterview: false,
        mockInterviewRemaining: 0,
        startsAt: null,
        endsAt: null,
      };
    }

    return {
      audience,
      packageCode: freePackage.code,
      packageName: freePackage.name,
      entitlementId: null,
      isVirtualFree: true,
      maxActiveJobs: freePackage.maxActiveJobs,
      monthlyJobCreateLimit: freePackage.monthlyJobCreateLimit,
      maxApplicantsPerJob: freePackage.maxApplicantsPerJob,
      cvUnlockRemaining: freePackage.cvUnlockQuota ?? 0,
      aiRanking: freePackage.aiRanking,
      advancedFilters: freePackage.advancedFilters,
      recruitmentStats: freePackage.recruitmentStats,
      talentPoolAccess: freePackage.talentPoolAccess,
      jobSeekingAccess: Boolean(freePackage.jobSeekingAccess),
      jdFitAnalysis: freePackage.jdFitAnalysis,
      cvImproveSuggestions: freePackage.cvImproveSuggestions,
      jdFitRemaining: freePackage.jdFitQuota ?? 0,
      aiMockInterview: freePackage.aiMockInterview,
      mockInterviewRemaining: freePackage.mockInterviewQuota ?? 0,
      startsAt: null,
      endsAt: null,
    };
  }

  private toFeatures(
    row: EntitlementRow,
    audience: PackageAudience,
    isVirtualFree: boolean,
  ): EntitlementFeatures {
    return {
      audience,
      packageCode: row.package.code,
      packageName: row.package.name,
      entitlementId: row.id,
      isVirtualFree,
      maxActiveJobs: row.maxActiveJobs,
      monthlyJobCreateLimit: row.monthlyJobCreateLimit,
      maxApplicantsPerJob: row.maxApplicantsPerJob,
      cvUnlockRemaining: row.cvUnlockRemaining,
      aiRanking: row.aiRanking,
      advancedFilters: row.advancedFilters,
      recruitmentStats: row.recruitmentStats,
      talentPoolAccess: row.talentPoolAccess,
      jobSeekingAccess: row.jobSeekingAccess ?? false,
      jdFitAnalysis: row.jdFitAnalysis,
      cvImproveSuggestions: row.cvImproveSuggestions,
      jdFitRemaining: row.jdFitRemaining,
      aiMockInterview: row.aiMockInterview,
      mockInterviewRemaining: row.mockInterviewRemaining,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
    };
  }
}
