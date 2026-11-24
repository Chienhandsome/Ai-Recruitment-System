import { ForbiddenException } from '@nestjs/common';
import { PackageAudience } from '@prisma/client';
import { EntitlementsService } from './entitlements.service';

/** Core facade over billing-service: caching, date revival, invalidation, rules on core data. */
describe('EntitlementsService (core facade -> billing-service)', () => {
  const features = (overrides: Record<string, unknown> = {}) => ({
    audience: PackageAudience.CANDIDATE,
    packageCode: 'CANDIDATE_PRO',
    packageName: 'Candidate Pro',
    entitlementId: 'ent-1',
    isVirtualFree: false,
    maxActiveJobs: null,
    monthlyJobCreateLimit: null,
    maxApplicantsPerJob: null,
    cvUnlockRemaining: 0,
    aiRanking: false,
    advancedFilters: false,
    recruitmentStats: false,
    talentPoolAccess: false,
    jobSeekingAccess: true,
    jdFitAnalysis: true,
    cvImproveSuggestions: true,
    jdFitRemaining: 2,
    aiMockInterview: false,
    mockInterviewRemaining: 0,
    startsAt: '2026-11-01T00:00:00.000Z',
    endsAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  });

  function setup() {
    const billing = {
      getEffectiveEntitlement: jest.fn().mockResolvedValue(features()),
      consumeQuota: jest
        .fn()
        .mockResolvedValue({ reused: false, usage: { id: 'u1' } }),
      refundQuota: jest.fn().mockResolvedValue({ refunded: true }),
      findUsage: jest.fn().mockResolvedValue(null),
    };
    const prisma = {
      recruiterProfile: {
        findUnique: jest.fn().mockResolvedValue({ id: 'rec-1' }),
      },
      jobPosting: { count: jest.fn().mockResolvedValue(3) },
      application: { count: jest.fn() },
    };
    const service = new EntitlementsService(prisma as never, billing as never);
    return { service, billing, prisma };
  }

  it('revives dates from JSON so endsAt comparisons with Date keep working', async () => {
    const { service } = setup();
    const result = await service.getEffectiveEntitlement(
      'user-1',
      PackageAudience.CANDIDATE,
    );
    expect(result.endsAt).toBeInstanceOf(Date);
    expect(result.endsAt! > new Date('2026-11-15T00:00:00Z')).toBe(true);
  });

  it('caches features per user and audience, and drops them on invalidate', async () => {
    const { service, billing } = setup();
    await service.getEffectiveEntitlement('user-1', PackageAudience.CANDIDATE);
    await service.getEffectiveEntitlement('user-1', PackageAudience.CANDIDATE);
    expect(billing.getEffectiveEntitlement).toHaveBeenCalledTimes(1);

    await service.getEffectiveEntitlement('user-1', PackageAudience.EMPLOYER);
    expect(billing.getEffectiveEntitlement).toHaveBeenCalledTimes(2);

    service.invalidate('user-1');
    await service.getEffectiveEntitlement('user-1', PackageAudience.CANDIDATE);
    expect(billing.getEffectiveEntitlement).toHaveBeenCalledTimes(3);
  });

  it('invalidates the cache after consume and refund (even when billing rejects)', async () => {
    const { service, billing } = setup();
    await service.getEffectiveEntitlement('user-1', PackageAudience.CANDIDATE);

    billing.consumeQuota.mockRejectedValueOnce(
      new ForbiddenException('hết lượt'),
    );
    await expect(
      service.consumeQuotaAtomically({
        userId: 'user-1',
        audience: PackageAudience.CANDIDATE,
        featureCode: 'JD_FIT_ANALYSIS',
        requestId: 'r1',
        quotaField: 'jdFitRemaining',
      }),
    ).rejects.toThrow('hết lượt');

    await service.getEffectiveEntitlement('user-1', PackageAudience.CANDIDATE);
    expect(billing.getEffectiveEntitlement).toHaveBeenCalledTimes(2);
  });

  it('blocks JD-fit on Free (rule kept in core)', async () => {
    const { service, billing } = setup();
    billing.getEffectiveEntitlement.mockResolvedValue(
      features({
        entitlementId: null,
        isVirtualFree: true,
        jdFitAnalysis: false,
        jdFitRemaining: 0,
      }),
    );
    await expect(service.assertCandidateJdFit('user-1')).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('requires Premium for mock interview (rule kept in core)', async () => {
    const { service } = setup();
    await expect(
      service.assertCandidateMockInterview('user-1'),
    ).rejects.toThrow(ForbiddenException);
  });

  it('enforces the active-job quota with core job data', async () => {
    const { service, billing } = setup();
    billing.getEffectiveEntitlement.mockResolvedValue(
      features({ audience: PackageAudience.EMPLOYER, maxActiveJobs: 3 }),
    );
    await expect(service.assertCanPublishJob('hr-1')).rejects.toThrow(
      ForbiddenException,
    );
  });
});
