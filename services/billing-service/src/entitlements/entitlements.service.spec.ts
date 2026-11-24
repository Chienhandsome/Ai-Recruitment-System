import { ForbiddenException } from '@nestjs/common';
import { EntitlementStatus, PackageAudience } from '@prisma/client';
import { EntitlementsService } from './entitlements.service';
import { PACKAGE_CODES, USAGE_FEATURES } from '../billing/billing.types';

describe('EntitlementsService (candidate + shared core)', () => {
  let service: EntitlementsService;
  let prisma: any;

  const freeCandidate = {
    id: 'pkg-c-free',
    code: PACKAGE_CODES.CANDIDATE_FREE,
    name: 'Candidate Free',
    audience: PackageAudience.CANDIDATE,
    maxActiveJobs: null,
    monthlyJobCreateLimit: null,
    maxApplicantsPerJob: null,
    cvUnlockQuota: 0,
    aiRanking: false,
    advancedFilters: false,
    recruitmentStats: false,
    talentPoolAccess: false,
    jobSeekingAccess: false,
    jdFitAnalysis: false,
    cvImproveSuggestions: false,
    jdFitQuota: 0,
    aiMockInterview: false,
    mockInterviewQuota: 0,
    durationDays: null,
    priceVnd: 0,
  };

  const proCandidate = {
    ...freeCandidate,
    id: 'pkg-c-pro',
    code: PACKAGE_CODES.CANDIDATE_PRO,
    name: 'Candidate Pro',
    priceVnd: 69000,
    durationDays: 30,
    jobSeekingAccess: true,
    jdFitAnalysis: true,
    cvImproveSuggestions: true,
    jdFitQuota: 10,
  };

  const premiumCandidate = {
    ...proCandidate,
    id: 'pkg-c-premium',
    code: PACKAGE_CODES.CANDIDATE_PREMIUM,
    name: 'Candidate Premium',
    priceVnd: 129000,
    aiMockInterview: true,
    mockInterviewQuota: 5,
  };

  beforeEach(() => {
    prisma = {
      servicePackage: {
        findUnique: jest.fn().mockResolvedValue(freeCandidate),
        findFirst: jest.fn(),
      },
      packageEntitlement: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn().mockResolvedValue(null),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        update: jest.fn(),
        create: jest.fn(),
      },
      packageUsageLog: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn(),
        update: jest.fn(),
      },
      jobPosting: { count: jest.fn().mockResolvedValue(0) },
      recruiterProfile: { findUnique: jest.fn() },
      $transaction: jest.fn(async (fn: (tx: typeof prisma) => unknown) =>
        fn(prisma),
      ),
    };
    service = new EntitlementsService(prisma, { getBillingContext: jest.fn().mockResolvedValue({ userId: 'u', status: 'ACTIVE', roles: [], hasRecruiterProfile: true, hasCandidateProfile: true, activeJobCount: 0, jobsCreatedThisMonth: 0 }) } as any);
  });

  it('returns virtual Free without creating DB entitlement', async () => {
    const result = await service.getEffectiveEntitlement(
      'user-1',
      PackageAudience.CANDIDATE,
    );
    expect(result.isVirtualFree).toBe(true);
    expect(result.packageCode).toBe(PACKAGE_CODES.CANDIDATE_FREE);
    expect(result.entitlementId).toBeNull();
    expect(prisma.packageEntitlement.create).not.toHaveBeenCalled();
  });

  // Feature assertions (assertCandidateJdFit...) live in core; billing enforces
  // the same rule when the quota is consumed.
  it('blocks JD-fit quota consumption on Free', async () => {
    await expect(
      service.consumeQuotaAtomically({
        userId: 'user-1',
        audience: PackageAudience.CANDIDATE,
        featureCode: USAGE_FEATURES.JD_FIT_ANALYSIS,
        requestId: 'req-free',
        quotaField: 'jdFitRemaining',
      }),
    ).rejects.toThrow(ForbiddenException);
    expect(prisma.packageEntitlement.updateMany).not.toHaveBeenCalledWith(
      expect.objectContaining({ data: { jdFitRemaining: { decrement: 1 } } }),
    );
  });

  it('allows JD-fit on Pro and consumes quota idempotently', async () => {
    prisma.packageEntitlement.findMany.mockResolvedValue([
      {
        id: 'ent-pro',
        maxActiveJobs: null,
        monthlyJobCreateLimit: null,
        maxApplicantsPerJob: null,
        cvUnlockRemaining: 0,
        aiRanking: false,
        advancedFilters: false,
        recruitmentStats: false,
        talentPoolAccess: false,
        jdFitAnalysis: true,
        cvImproveSuggestions: true,
        jdFitRemaining: 10,
        aiMockInterview: false,
        mockInterviewRemaining: 0,
        startsAt: new Date(),
        endsAt: new Date(Date.now() + 86400000),
        package: proCandidate,
      },
    ]);
    prisma.packageUsageLog.create.mockResolvedValue({
      id: 'usage-1',
      requestId: 'req-1',
      status: 'CONSUMED',
    });

    const first = await service.consumeQuotaAtomically({
      userId: 'user-1',
      audience: PackageAudience.CANDIDATE,
      featureCode: USAGE_FEATURES.JD_FIT_ANALYSIS,
      requestId: 'req-1',
      quotaField: 'jdFitRemaining',
    });
    expect(first.reused).toBe(false);
    expect(prisma.packageEntitlement.updateMany).toHaveBeenCalled();

    prisma.packageUsageLog.findUnique.mockResolvedValue({
      id: 'usage-1',
      requestId: 'req-1',
      status: 'CONSUMED',
    });
    const second = await service.consumeQuotaAtomically({
      userId: 'user-1',
      audience: PackageAudience.CANDIDATE,
      featureCode: USAGE_FEATURES.JD_FIT_ANALYSIS,
      requestId: 'req-1',
      quotaField: 'jdFitRemaining',
    });
    expect(second.reused).toBe(true);
  });

  it('refunds quota on AI failure path', async () => {
    prisma.packageUsageLog.findUnique.mockResolvedValue({
      id: 'usage-1',
      entitlementId: 'ent-pro',
      status: 'CONSUMED',
    });
    await service.refundQuotaForRequest({
      userId: 'user-1',
      requestId: 'req-fail',
      quotaField: 'jdFitRemaining',
    });
    expect(prisma.packageEntitlement.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { jdFitRemaining: { increment: 1 } },
      }),
    );
    expect(prisma.packageUsageLog.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { status: 'REFUNDED' },
      }),
    );
  });

  it('rejects concurrent consume when quota is zero', async () => {
    prisma.packageEntitlement.findMany.mockResolvedValue([
      {
        id: 'ent-pro',
        maxActiveJobs: null,
        monthlyJobCreateLimit: null,
        maxApplicantsPerJob: null,
        cvUnlockRemaining: 0,
        aiRanking: false,
        advancedFilters: false,
        recruitmentStats: false,
        talentPoolAccess: false,
        jdFitAnalysis: true,
        cvImproveSuggestions: true,
        jdFitRemaining: 0,
        aiMockInterview: false,
        mockInterviewRemaining: 0,
        startsAt: new Date(),
        endsAt: new Date(Date.now() + 86400000),
        package: proCandidate,
      },
    ]);
    prisma.packageEntitlement.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      service.consumeQuotaAtomically({
        userId: 'user-1',
        audience: PackageAudience.CANDIDATE,
        featureCode: USAGE_FEATURES.JD_FIT_ANALYSIS,
        requestId: 'req-empty',
        quotaField: 'jdFitRemaining',
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('upgrades Pro to Premium by expiring prior paid entitlement', async () => {
    prisma.packageEntitlement.findUnique.mockResolvedValue(null);
    prisma.servicePackage.findFirst.mockResolvedValue(premiumCandidate);
    prisma.packageEntitlement.create.mockResolvedValue({
      id: 'ent-premium',
      package: premiumCandidate,
    });

    await service.activateFromPaidOrder({
      userId: 'user-1',
      packageId: premiumCandidate.id,
      orderId: 'order-premium',
      audience: PackageAudience.CANDIDATE,
    });

    expect(prisma.packageEntitlement.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { status: EntitlementStatus.EXPIRED },
      }),
    );
    expect(prisma.packageEntitlement.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          orderId: 'order-premium',
          aiMockInterview: true,
          mockInterviewRemaining: 5,
          jdFitRemaining: 10,
          jobSeekingAccess: true,
        }),
      }),
    );
  });

  it('requires Premium for mock interview', async () => {
    prisma.packageEntitlement.findMany.mockResolvedValue([
      {
        id: 'ent-pro',
        maxActiveJobs: null,
        monthlyJobCreateLimit: null,
        maxApplicantsPerJob: null,
        cvUnlockRemaining: 0,
        aiRanking: false,
        advancedFilters: false,
        recruitmentStats: false,
        talentPoolAccess: false,
        jdFitAnalysis: true,
        cvImproveSuggestions: true,
        jdFitRemaining: 5,
        aiMockInterview: false,
        mockInterviewRemaining: 0,
        startsAt: new Date(),
        endsAt: new Date(Date.now() + 86400000),
        package: proCandidate,
      },
    ]);
    prisma.packageEntitlement.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      service.consumeQuotaAtomically({
        userId: 'user-1',
        audience: PackageAudience.CANDIDATE,
        featureCode: USAGE_FEATURES.AI_MOCK_INTERVIEW,
        requestId: 'req-mock',
        quotaField: 'mockInterviewRemaining',
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('charges again when the same requestId was refunded earlier (no free retry)', async () => {
    prisma.packageEntitlement.findMany.mockResolvedValue([
      {
        id: 'ent-pro',
        maxActiveJobs: null,
        monthlyJobCreateLimit: null,
        maxApplicantsPerJob: null,
        cvUnlockRemaining: 0,
        aiRanking: false,
        advancedFilters: false,
        recruitmentStats: false,
        talentPoolAccess: false,
        jdFitAnalysis: true,
        cvImproveSuggestions: true,
        jdFitRemaining: 5,
        aiMockInterview: false,
        mockInterviewRemaining: 0,
        startsAt: new Date(),
        endsAt: new Date(Date.now() + 86400000),
        package: proCandidate,
      },
    ]);
    prisma.packageUsageLog.findUnique.mockResolvedValue({
      id: 'usage-1',
      entitlementId: 'ent-pro',
      status: 'REFUNDED',
    });
    prisma.packageUsageLog.updateMany = jest.fn().mockResolvedValue({ count: 1 });
    prisma.packageUsageLog.findUniqueOrThrow = jest
      .fn()
      .mockResolvedValue({ id: 'usage-1', status: 'CONSUMED' });

    const result = await service.consumeQuotaAtomically({
      userId: 'user-1',
      audience: PackageAudience.CANDIDATE,
      featureCode: USAGE_FEATURES.JD_FIT_ANALYSIS,
      requestId: 'req-retry',
      quotaField: 'jdFitRemaining',
    });

    expect(result.reused).toBe(false);
    expect(prisma.packageEntitlement.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { jdFitRemaining: { decrement: 1 } } }),
    );
    expect(prisma.packageUsageLog.updateMany).toHaveBeenCalledWith({
      where: { id: 'usage-1', status: 'REFUNDED' },
      data: { status: 'CONSUMED', entitlementId: 'ent-pro' },
    });
    expect(prisma.packageUsageLog.create).not.toHaveBeenCalled();
  });

  it('rejects an unknown quota field instead of writing an arbitrary column', async () => {
    await expect(
      service.consumeQuotaAtomically({
        userId: 'user-1',
        audience: PackageAudience.CANDIDATE,
        featureCode: 'X',
        requestId: 'req-x',
        quotaField: 'priceVnd' as never,
      }),
    ).rejects.toThrow('Unknown quota field');
  });

  describe('creditQuota (warranty refund command)', () => {
    const command = {
      userId: 'user-1',
      audience: 'EMPLOYER' as const,
      quotaField: 'cvUnlockRemaining' as const,
      amount: 1,
      requestId: 'warranty:claim-1',
      featureCode: 'WARRANTY_REFUND',
      refType: 'WARRANTY_CLAIM',
      refId: 'claim-1',
      occurredAt: new Date().toISOString(),
    };

    it('credits the active paid entitlement once and logs it', async () => {
      prisma.packageUsageLog.findUnique.mockResolvedValue(null);
      prisma.packageEntitlement.findFirst = jest.fn().mockResolvedValue({ id: 'ent-hr' });

      const result = await service.creditQuota(command);

      expect(result).toEqual({ credited: true, reason: 'APPLIED' });
      expect(prisma.packageEntitlement.update).toHaveBeenCalledWith({
        where: { id: 'ent-hr' },
        data: { cvUnlockRemaining: { increment: 1 } },
      });
      expect(prisma.packageUsageLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ requestId: 'warranty:claim-1', status: 'REFUNDED' }),
      });
    });

    it('is idempotent on requestId', async () => {
      prisma.packageUsageLog.findUnique.mockResolvedValue({ id: 'usage-1' });

      const result = await service.creditQuota(command);

      expect(result).toEqual({ credited: false, reason: 'DUPLICATE' });
      expect(prisma.packageEntitlement.update).not.toHaveBeenCalledWith(
        expect.objectContaining({ data: { cvUnlockRemaining: { increment: 1 } } }),
      );
    });

    it('skips when there is no active paid entitlement', async () => {
      prisma.packageUsageLog.findUnique.mockResolvedValue(null);
      prisma.packageEntitlement.findFirst = jest.fn().mockResolvedValue(null);

      await expect(service.creditQuota(command)).resolves.toEqual({
        credited: false,
        reason: 'NO_ACTIVE_ENTITLEMENT',
      });
    });
  });
});
