import { CandidateJobSeekingService } from './candidate-job-seeking.service';
import { CandidateEntitlementSyncConsumer } from './candidate-entitlement-sync.consumer';

/**
 * The talent-pool visibility filter no longer joins package_entitlements: the
 * job-seeking snapshot is refreshed from billing.entitlement.changed.v1.
 */
describe('Candidate job-seeking snapshot sync from billing events', () => {
  const now = Date.now();

  function setup(
    profile: Record<string, unknown> | null,
    features: Record<string, unknown>,
  ) {
    const prisma = {
      candidateProfile: {
        findUnique: jest.fn().mockResolvedValue(profile),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    const entitlements = {
      invalidate: jest.fn(),
      getEffectiveEntitlement: jest.fn().mockResolvedValue(features),
    };
    const service = new CandidateJobSeekingService(
      prisma as never,
      entitlements as never,
    );
    const consumer = new CandidateEntitlementSyncConsumer(service);
    return { prisma, entitlements, service, consumer };
  }

  const enabledProfile = {
    id: 'cp-1',
    jobSeekingEnabled: true,
    jobSeekingUntil: new Date(now + 5 * 86400000),
    jobSeekingEntitlementId: 'ent-old',
  };

  it('moves the visibility window to the new entitlement after an upgrade', async () => {
    const newEnd = new Date(now + 60 * 86400000);
    const { prisma, entitlements, consumer } = setup(enabledProfile, {
      jobSeekingAccess: true,
      entitlementId: 'ent-new',
      endsAt: newEnd,
    });

    await consumer.handle({
      userId: 'user-1',
      audience: 'CANDIDATE',
      reason: 'ACTIVATED',
    });

    expect(entitlements.invalidate).toHaveBeenCalledWith('user-1');
    expect(prisma.candidateProfile.update).toHaveBeenCalledWith({
      where: { id: 'cp-1' },
      data: { jobSeekingUntil: newEnd, jobSeekingEntitlementId: 'ent-new' },
    });
  });

  it('turns job seeking off when the new package has no job-seeking access', async () => {
    const { prisma, consumer } = setup(enabledProfile, {
      jobSeekingAccess: false,
      entitlementId: null,
      endsAt: null,
    });

    await consumer.handle({
      userId: 'user-1',
      audience: 'CANDIDATE',
      reason: 'ACTIVATED',
    });

    expect(prisma.candidateProfile.update).toHaveBeenCalledWith({
      where: { id: 'cp-1' },
      data: {
        jobSeekingEnabled: false,
        isProfilePublic: false,
        jobSeekingUntil: null,
        jobSeekingEntitlementId: null,
      },
    });
  });

  it('does nothing for employer events or candidates who never enabled job seeking', async () => {
    const employer = setup(enabledProfile, {});
    await employer.consumer.handle({
      userId: 'user-1',
      audience: 'EMPLOYER',
      reason: 'CONSUMED',
    });
    expect(employer.prisma.candidateProfile.findUnique).not.toHaveBeenCalled();

    const notEnabled = setup(
      { ...enabledProfile, jobSeekingEnabled: false },
      {},
    );
    await notEnabled.consumer.handle({
      userId: 'user-1',
      audience: 'CANDIDATE',
      reason: 'CONSUMED',
    });
    expect(notEnabled.prisma.candidateProfile.update).not.toHaveBeenCalled();
  });

  it('skips the write when nothing changed (e.g. quota consumed)', async () => {
    const { prisma, consumer } = setup(enabledProfile, {
      jobSeekingAccess: true,
      entitlementId: 'ent-old',
      endsAt: enabledProfile.jobSeekingUntil,
    });

    await consumer.handle({
      userId: 'user-1',
      audience: 'CANDIDATE',
      reason: 'CONSUMED',
    });

    expect(prisma.candidateProfile.update).not.toHaveBeenCalled();
  });
});
