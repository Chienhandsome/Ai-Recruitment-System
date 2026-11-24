import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { TalentPoolService } from './talent-pool.service';
import { talentPoolVisibilityWhere } from './talent-pool-visibility';

describe('TalentPoolService paid visibility and contact privacy', () => {
  let prisma: any;
  let entitlements: any;
  let service: TalentPoolService;
  const profile = {
    id: 'candidate',
    fullName: 'Nguyen Van A',
    desiredTitle: 'Engineer',
    professionalSummary: 'Summary',
    address: '123 Street, District 1, HCM',
    email: 'private@example.com',
    phone: '0900000000',
    linkedinUrl: null,
    githubUrl: null,
    portfolioUrl: null,
    candidateSkills: [],
  };
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date('2026-10-18T00:00:00Z'));
    prisma = {
      candidateProfile: {
        count: jest.fn().mockResolvedValue(1),
        findMany: jest.fn().mockResolvedValue([profile]),
        findFirst: jest.fn().mockResolvedValue(profile),
      },
      cvUnlock: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({}),
      },
    };
    prisma.$transaction = jest.fn(async (fn: (tx: typeof prisma) => unknown) =>
      fn(prisma),
    );
    entitlements = {
      assertTalentPool: jest
        .fn()
        .mockResolvedValue({ entitlementId: 'hr-ent', cvUnlockRemaining: 2 }),
      consumeQuotaAtomically: jest.fn().mockResolvedValue({
        reused: false,
        usage: { entitlementId: 'hr-ent' },
      }),
      refundQuotaForRequest: jest.fn().mockResolvedValue(undefined),
    };
    service = new TalentPoolService(prisma, entitlements);
  });
  afterEach(() => jest.useRealTimers());

  it('blocks HR without talent-pool access before reading any candidate data', async () => {
    entitlements.assertTalentPool.mockRejectedValue(new ForbiddenException());
    await expect(service.search('hr', { page: 1, limit: 20 })).rejects.toThrow(
      ForbiddenException,
    );
    await expect(service.getCandidate('hr', 'candidate')).rejects.toThrow(
      ForbiddenException,
    );
    await expect(service.unlock('hr', 'candidate')).rejects.toThrow(
      ForbiddenException,
    );
    expect(prisma.candidateProfile.findFirst).not.toHaveBeenCalled();
    expect(prisma.candidateProfile.findMany).not.toHaveBeenCalled();
  });

  it('filters consent and live candidate entitlement in SQL before counting and pagination', async () => {
    const result = await service.search('hr', {
      page: 2,
      limit: 20,
      skill: 'Java',
    });
    const eligibility = talentPoolVisibilityWhere(new Date());
    expect(prisma.candidateProfile.count.mock.calls[0][0].where).toMatchObject(
      eligibility,
    );
    expect(prisma.candidateProfile.findMany.mock.calls[0][0]).toMatchObject({
      where: eligibility,
      skip: 20,
      take: 20,
    });
    // Live candidate package = snapshot kept in sync from billing-service events.
    expect(eligibility).toMatchObject({
      jobSeekingUntil: { gt: new Date() },
      jobSeekingEntitlementId: { not: null },
    });
    expect(result.data[0].contact).toBeNull();
    expect(JSON.stringify(result.data)).not.toContain('private@example.com');
    expect(result.data[0].displayName).not.toBe(profile.fullName);
  });

  it('rejects hidden or expired profiles on detail and unlock, including old links', async () => {
    prisma.candidateProfile.findFirst.mockResolvedValue(null);
    await expect(service.getCandidate('hr', 'candidate')).rejects.toThrow(
      NotFoundException,
    );
    await expect(service.unlock('hr', 'candidate')).rejects.toThrow(
      NotFoundException,
    );
    expect(prisma.candidateProfile.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'candidate', ...talentPoolVisibilityWhere(new Date()) },
      }),
    );
    expect(entitlements.consumeQuotaAtomically).not.toHaveBeenCalled();
  });

  it('redacts contacts embedded in list and detail fields until this HR unlocks the profile', async () => {
    const privateProfile = {
      ...profile,
      professionalSummary:
        'Email private@example.com hoặc 090 000 0000. Node.js, Java 17.',
      workExperiences: [
        {
          companyName: 'Example',
          positionTitle: 'Engineer',
          description: 'github.com/private-person',
        },
      ],
      educations: [
        {
          schoolName: 'University - private@example.com',
          major: 'Computer Science',
          degree: 'Bachelor',
        },
      ],
    };
    prisma.candidateProfile.findMany.mockResolvedValue([privateProfile]);
    prisma.candidateProfile.findFirst.mockResolvedValue(privateProfile);
    const list = await service.search('hr', { page: 1, limit: 20 });
    const detail = await service.getCandidate('hr', 'candidate');
    for (const card of [list.data[0], detail]) {
      expect(card.contact).toBeNull();
      expect(JSON.stringify(card)).not.toMatch(
        /private@example.com|090[ .]*000[ .]*0000|github.com\/private-person/,
      );
      expect(card.professionalSummary).toContain('Node.js, Java 17');
    }
    prisma.cvUnlock.findUnique.mockResolvedValue({ id: 'unlock' });
    const unlocked = await service.getCandidate('hr', 'candidate');
    expect(unlocked.professionalSummary).toBe(
      privateProfile.professionalSummary,
    );
    expect(unlocked.workExperiences).toEqual(privateProfile.workExperiences);
    expect(unlocked.educations).toEqual(privateProfile.educations);
    expect(unlocked.contact?.email).toBe(profile.email);
    expect(privateProfile.professionalSummary).toContain('private@example.com');
  });

  it('refunds the quota if the candidate withdraws before the unlock is recorded', async () => {
    prisma.candidateProfile.findFirst
      .mockResolvedValueOnce(profile)
      .mockResolvedValueOnce(null);
    await expect(service.unlock('hr', 'candidate')).rejects.toThrow(
      NotFoundException,
    );
    expect(prisma.cvUnlock.create).not.toHaveBeenCalled();
    expect(entitlements.refundQuotaForRequest).toHaveBeenCalledWith({
      userId: 'hr',
      requestId: 'cv-unlock:hr:candidate',
      quotaField: 'cvUnlockRemaining',
    });
  });

  it('does not charge twice for a previously unlocked profile', async () => {
    prisma.cvUnlock.findUnique.mockResolvedValue({ id: 'existing' });
    const result = await service.unlock('hr', 'candidate');
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(entitlements.consumeQuotaAtomically).not.toHaveBeenCalled();
    expect(result.contact?.email).toBe(profile.email);
  });

  it('checks HR expiry and debits quota once (idempotent requestId) before exposing contact', async () => {
    prisma.cvUnlock.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'unlock' });
    const result = await service.unlock('hr', 'candidate');
    // billing-service enforces ACTIVE, window, talentPoolAccess and quota > 0.
    expect(entitlements.consumeQuotaAtomically).toHaveBeenCalledWith({
      userId: 'hr',
      audience: 'EMPLOYER',
      featureCode: 'CV_UNLOCK',
      requestId: 'cv-unlock:hr:candidate',
      quotaField: 'cvUnlockRemaining',
      refType: 'candidate_profile',
      refId: 'candidate',
      requireTalentPoolAccess: true,
    });
    expect(prisma.cvUnlock.create).toHaveBeenCalledWith({
      data: {
        entitlementId: 'hr-ent',
        unlockedByUserId: 'hr',
        candidateProfileId: 'candidate',
      },
    });
    expect(entitlements.refundQuotaForRequest).not.toHaveBeenCalled();
    expect(result.contact?.phone).toBe(profile.phone);
  });

  it('keeps contact hidden and creates no unlock when quota is exhausted concurrently', async () => {
    entitlements.consumeQuotaAtomically.mockRejectedValue(
      new ForbiddenException('Không còn lượt mở khóa CV.'),
    );
    await expect(service.unlock('hr', 'candidate')).rejects.toThrow(
      ForbiddenException,
    );
    expect(prisma.cvUnlock.create).not.toHaveBeenCalled();
  });

  it('returns the contact read inside the transaction without a fallible post-commit read', async () => {
    const tx = {
      candidateProfile: { findFirst: jest.fn().mockResolvedValue(profile) },
      cvUnlock: {
        create: jest.fn().mockResolvedValue({ id: 'unlock' }),
        findUnique: jest.fn().mockResolvedValue({ id: 'unlock' }),
      },
    };
    // The candidate withdraws as the transaction commits. The authorized
    // response must already exist; a new read would return 404 after charging.
    prisma.candidateProfile.findFirst
      .mockResolvedValueOnce(profile)
      .mockResolvedValue(null);
    prisma.$transaction.mockImplementation(
      async (fn: (client: typeof tx) => unknown) => fn(tx),
    );

    const result = await service.unlock('hr', 'candidate');

    expect(result.contact?.email).toBe(profile.email);
    expect(prisma.candidateProfile.findFirst).toHaveBeenCalledTimes(1);
    expect(tx.cvUnlock.create).toHaveBeenCalledTimes(1);
    expect(entitlements.assertTalentPool).toHaveBeenCalledTimes(1);
  });

  it.each(['withdrawn', 'read failure'])(
    'aborts the quota transaction if the final contact read fails: %s',
    async (failure) => {
      const tx = {
        candidateProfile: {
          findFirst: jest.fn().mockResolvedValueOnce(profile),
        },
        cvUnlock: prisma.cvUnlock,
      };
      const error = new Error('Contact read unavailable');
      if (failure === 'withdrawn')
        tx.candidateProfile.findFirst.mockResolvedValueOnce(null);
      else tx.candidateProfile.findFirst.mockRejectedValueOnce(error);
      let committed = false;
      prisma.$transaction.mockImplementation(
        async (fn: (client: typeof tx) => unknown) => {
          const response = await fn(tx);
          committed = true;
          return response;
        },
      );

      await expect(service.unlock('hr', 'candidate')).rejects.toThrow(
        failure === 'withdrawn' ? NotFoundException : error,
      );
      expect(committed).toBe(false);
      expect(entitlements.consumeQuotaAtomically).toHaveBeenCalledTimes(1);
      // Compensation: the quota debited in billing-service is given back.
      expect(entitlements.refundQuotaForRequest).toHaveBeenCalledTimes(1);
    },
  );
});
