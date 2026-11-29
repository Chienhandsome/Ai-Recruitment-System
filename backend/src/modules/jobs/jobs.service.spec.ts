/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-member-access */
import { NotFoundException } from '@nestjs/common';
import { JobsService } from './jobs.service';
import { JobCacheService } from '../../infrastructure/cache/job-cache.service';

const publishedJob = {
  id: 'job-1',
  jobCode: 'JOB-2608-1001',
  title: 'Backend Engineer',
  recruiterId: 'recruiter-1',
  departmentId: 'department-1',
  description: 'Build reliable APIs.',
  requirements: 'NestJS experience',
  benefits: 'Flexible working',
  employmentType: 'FULL_TIME',
  experienceLevel: 'MIDDLE',
  status: 'PUBLISHED',
  minSalary: 20_000_000,
  maxSalary: 30_000_000,
  currency: 'VND',
  location: 'Ho Chi Minh City',
  requiredExperienceYears: 3,
  autoShortlistThreshold: 80,
  autoRejectThreshold: 40,
  rejectOnMissingMandatory: true,
  skillWeight: 40,
  experienceWeight: 30,
  educationWeight: 15,
  otherWeight: 15,
  expiryDate: new Date('2026-09-01T00:00:00.000Z'),
  publishedAt: new Date('2026-08-01T00:00:00.000Z'),
  closedAt: null,
  createdAt: new Date('2026-07-31T00:00:00.000Z'),
  updatedAt: new Date('2026-08-01T00:00:00.000Z'),
  categoryId: 'category-1',
  workingModel: 'HYBRID',
  requiresProofOfWork: false,
  proofOfWorkType: null,
  recruiter: {
    company: { id: 'company-1', name: 'Công ty Công nghệ Việt', logoUrl: null },
  },
  department: { id: 'department-1', name: 'Engineering' },
  category: {
    id: 'category-1',
    name: 'Công nghệ thông tin',
    slug: 'it-software',
  },
  jobSkills: [
    {
      requirementType: 'MANDATORY',
      skill: { id: 'skill-1', name: 'NestJS' },
    },
  ],
  jobCertificates: [
    {
      id: 'certificate-1',
      certificateName: 'AWS Certified Developer',
      requirementType: 'PREFERRED',
    },
  ],
};

describe('JobsService candidate browsing', () => {
  it('invalidates after a scheduled expiry update commits', async () => {
    const events: string[] = [];
    const prisma = {
      jobPosting: {
        findMany: jest.fn().mockResolvedValue([{ id: 'expired', recruiter: null }]),
        update: jest.fn().mockImplementation(() => {
          events.push('committed');
          return Promise.resolve({});
        }),
      },
    } as any;
    const cache = { invalidate: jest.fn().mockImplementation(() => {
      events.push('invalidated');
      return Promise.resolve();
    }) } as unknown as JobCacheService;
    const service = new JobsService(prisma, {} as never, {} as never, cache);
    await service.handleAutoExpirePastJobs();
    expect(events).toEqual(['committed', 'invalidated']);
  });

  it('only queries active published jobs and returns a safe paginated contract', async () => {
    const prisma = {
      jobPosting: {
        count: jest.fn().mockResolvedValue(1),
        aggregate: jest.fn().mockResolvedValue({ _min: { expiryDate: null } }),
        findMany: jest.fn().mockResolvedValue([publishedJob]),
      },
    } as any;
    const service = new JobsService(prisma, {} as never, {
      assertCanPublishJob: jest.fn().mockResolvedValue({}),
      assertCanCreateJob: jest.fn().mockResolvedValue({}),
    } as never);

    const result = await service.findCandidateJobs({
      search: 'NestJS',
      page: 1,
      limit: 12,
    });

    expect(prisma.jobPosting.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: 'PUBLISHED',
          OR: [{ expiryDate: null }, { expiryDate: { gt: expect.any(Date) } }],
          AND: expect.any(Array),
        }),
        skip: 0,
        take: 12,
        orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
      }),
    );
    expect(result.meta).toEqual({
      total: 1,
      page: 1,
      limit: 12,
      totalPages: 1,
    });
    expect(result.data[0]).toEqual(
      expect.objectContaining({
        id: 'job-1',
        minSalary: 20_000_000,
        maxSalary: 30_000_000,
        company: expect.objectContaining({ name: 'Công ty Công nghệ Việt' }),
        skills: [
          { id: 'skill-1', name: 'NestJS', requirementType: 'MANDATORY' },
        ],
      }),
    );
    expect(result.data[0]).not.toHaveProperty('autoRejectThreshold');
    expect(result.data[0]).not.toHaveProperty('skillWeight');
    expect(result.data[0]).not.toHaveProperty('recruiterId');
  });

  it('returns candidate-safe details for an available job', async () => {
    const prisma = {
      jobPosting: {
        findFirst: jest.fn().mockResolvedValue(publishedJob),
        findMany: jest.fn().mockResolvedValue([]),
      },
      candidateProfile: { findUnique: jest.fn().mockResolvedValue(null) },
    } as any;
    const service = new JobsService(prisma, {} as never, {
      assertCanPublishJob: jest.fn().mockResolvedValue({}),
      assertCanCreateJob: jest.fn().mockResolvedValue({}),
    } as never);

    const result = await service.findCandidateJobById('job-1', 'user-1');

    expect(prisma.jobPosting.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'job-1',
          status: 'PUBLISHED',
          OR: [{ expiryDate: null }, { expiryDate: { gt: expect.any(Date) } }],
        },
      }),
    );
    expect(result).toEqual(
      expect.objectContaining({
        description: 'Build reliable APIs.',
        requirements: 'NestJS experience',
        certificates: [
          {
            id: 'certificate-1',
            name: 'AWS Certified Developer',
            requirementType: 'PREFERRED',
          },
        ],
      }),
    );
    expect(result).not.toHaveProperty('autoShortlistThreshold');
  });

  it('hides draft, closed, and expired jobs behind a not-found response', async () => {
    const prisma = {
      jobPosting: { findFirst: jest.fn().mockResolvedValue(null) },
    } as any;
    const service = new JobsService(prisma, {} as never, {
      assertCanPublishJob: jest.fn().mockResolvedValue({}),
      assertCanCreateJob: jest.fn().mockResolvedValue({}),
    } as never);

    await expect(
      service.findCandidateJobById('unavailable-job', 'user-1'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('recommends mobile and frontend jobs and filters out unrelated jobs for a React Native profile', async () => {
    const mobileJob = {
      ...publishedJob,
      id: 'job-mobile',
      title: 'React Native Developer',
      jobSkills: [
        {
          requirementType: 'MANDATORY',
          skill: { id: 'skill-rn', name: 'React Native', normalizedName: 'react-native' },
        },
        {
          requirementType: 'PREFERRED',
          skill: { id: 'skill-ts', name: 'TypeScript', normalizedName: 'typescript' },
        },
      ],
    };
    const feJob = {
      ...publishedJob,
      id: 'job-fe',
      title: 'Frontend Developer (ReactJS)',
      jobSkills: [
        {
          requirementType: 'MANDATORY',
          skill: { id: 'skill-react', name: 'ReactJS', normalizedName: 'react' },
        },
      ],
    };
    const accountantJob = {
      ...publishedJob,
      id: 'job-accountant',
      title: 'Chuyên viên Kế toán',
      category: {
        id: 'cat-acc',
        name: 'Kế toán / Kiểm toán',
        slug: 'accounting-audit',
      },
      jobSkills: [
        {
          requirementType: 'MANDATORY',
          skill: { id: 'skill-tax', name: 'Kế toán thuế', normalizedName: 'tax-accounting' },
        },
      ],
    };

    const candidateProfile = {
      id: 'cand-1',
      desiredTitle: 'React Native Developer',
      candidateSkills: [
        {
          skillId: 'skill-rn',
          proficiencyLevel: 'INTERMEDIATE',
          skill: { id: 'skill-rn', name: 'React Native', normalizedName: 'react-native' },
        },
        {
          skillId: 'skill-ts',
          proficiencyLevel: 'INTERMEDIATE',
          skill: { id: 'skill-ts', name: 'TypeScript', normalizedName: 'typescript' },
        },
      ],
    };

    const prisma = {
      candidateProfile: {
        findUnique: jest.fn().mockResolvedValue(candidateProfile),
      },
      jobPosting: {
        findMany: jest.fn().mockResolvedValue([feJob, accountantJob, mobileJob]),
      },
    } as any;
    const service = new JobsService(prisma, {} as never, {
      assertCanPublishJob: jest.fn().mockResolvedValue({}),
      assertCanCreateJob: jest.fn().mockResolvedValue({}),
    } as never);

    const result = await service.findRecommendedCandidateJobs('user-1', {
      page: 1,
      limit: 10,
    });

    // Accounting job should be filtered out (score < 15)
    expect(result.data.find((j) => j.id === 'job-accountant')).toBeUndefined();

    // Mobile job should rank first with higher matchScore than FE job
    const recommendedMobileJob = result.data[0] as (typeof result.data)[0] & {
      matchScore: number;
      matchedSkills: string[];
    };
    const recommendedFeJob = result.data[1] as (typeof result.data)[1] & {
      matchScore?: number;
    };
    expect(recommendedMobileJob.id).toBe('job-mobile');
    expect(recommendedMobileJob.matchScore).toBeGreaterThan(
      recommendedFeJob.matchScore || 0,
    );
    expect(recommendedMobileJob.matchedSkills).toContain('React Native');
    expect(recommendedMobileJob.matchedSkills).toContain('TypeScript');
  });

  it('falls back to findCandidateJobs when candidate has an empty profile', async () => {
    const prisma = {
      candidateProfile: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
      jobPosting: {
        count: jest.fn().mockResolvedValue(1),
        aggregate: jest.fn().mockResolvedValue({ _min: { expiryDate: null } }),
        findMany: jest.fn().mockResolvedValue([publishedJob]),
      },
    } as any;
    const service = new JobsService(prisma, {} as never, {
      assertCanPublishJob: jest.fn().mockResolvedValue({}),
      assertCanCreateJob: jest.fn().mockResolvedValue({}),
    } as never);

    const result = await service.findRecommendedCandidateJobs('user-no-profile', {
      page: 1,
      limit: 10,
    });

    expect(prisma.jobPosting.count).toHaveBeenCalled();
    expect(result.data.length).toBe(1);
  });
});

describe('JobsService moderation', () => {
  function harness(status: string, approval: Date | null = null, locked = false, companyName: string | null = 'Công ty Thật') {
    const update = jest.fn().mockImplementation(async ({ data }) => data);
    const assertCanPublishJob = jest.fn().mockResolvedValue({});
    const recruiterProfile = {
      findUnique: jest.fn().mockResolvedValue({ company: companyName ? { name: companyName } : null }),
    };
    const service = new JobsService({ jobPosting: { update }, recruiterProfile } as never, {} as never, { assertCanPublishJob } as never);
    jest.spyOn(service, 'findOne').mockResolvedValue({
      id: 'job-1', status, moderationApprovedAt: approval, moderationLockedAt: locked ? new Date() : null,
      recruiter: { userId: 'owner' }, hiredCount: 0, targetHires: 2,
      updatedAt: new Date(), closeReason: 'EXPIRED',
    } as never);
    return { service, update, assertCanPublishJob };
  }

  it('lets HR submit a draft but prevents direct publishing', async () => {
    const { service, update } = harness('DRAFT');
    await expect(service.update('owner', 'job-1', { status: 'PUBLISHED' })).rejects.toThrow();
    expect(update).not.toHaveBeenCalled();
    await expect(service.update('owner', 'job-1', { status: 'PENDING_REVIEW' }))
      .resolves.toMatchObject({
        status: 'PENDING_REVIEW',
        moderationSubmittedAt: expect.any(Date),
        moderationSubmittedById: 'owner',
      });
    expect(update.mock.calls[0][0].data).not.toHaveProperty('moderationReason');
  });

  it('refuses to submit a job for review when the recruiter has no company yet', async () => {
    const { service, update } = harness('DRAFT', null, false, null);
    await expect(service.update('owner', 'job-1', { status: 'PENDING_REVIEW' })).rejects.toThrow(
      /liên kết tài khoản với doanh nghiệp/,
    );
    expect(update).not.toHaveBeenCalled();
  });

  it('rejects a salary range where min is above max', async () => {
    const { service, update } = harness('DRAFT');
    await expect(service.update('owner', 'job-1', { minSalary: 30, maxSalary: 10 })).rejects.toThrow(
      /Lương tối thiểu/,
    );
    expect(update).not.toHaveBeenCalled();
  });

  it('still lets HR change status of a job saved with min salary above max', async () => {
    const { service } = harness('PUBLISHED', new Date());
    jest.spyOn(service, 'findOne').mockResolvedValue({
      id: 'job-1', status: 'PUBLISHED', moderationApprovedAt: new Date(), moderationLockedAt: null,
      recruiter: { userId: 'owner' }, hiredCount: 0, targetHires: 2,
      minSalary: 30, maxSalary: 10,
      updatedAt: new Date(), closeReason: null,
    } as never);
    await expect(service.update('owner', 'job-1', { status: 'CLOSED' }))
      .resolves.toMatchObject({ status: 'CLOSED' });
  });

  it('invalidates the approval when HR edits a published job', async () => {
    const { service } = harness('PUBLISHED', new Date());
    await expect(service.update('owner', 'job-1', { title: 'Updated job' }))
      .resolves.toMatchObject({ status: 'DRAFT', moderationApprovedAt: null });
  });

  it('keeps a locked job closed when HR extends the deadline', async () => {
    const { service, assertCanPublishJob } = harness('CLOSED', new Date(), true);
    const expiryDate = new Date(Date.now() + 86_400_000).toISOString();
    await expect(service.extendExpiry('owner', 'job-1', { expiryDate }))
      .resolves.toMatchObject({ status: 'CLOSED', reopened: false });
    expect(assertCanPublishJob).not.toHaveBeenCalled();
  });

  it('checks the owner plan before reopening an approved job', async () => {
    const { service, assertCanPublishJob } = harness('PAUSED', new Date());
    await expect(service.update('colleague', 'job-1', { status: 'PUBLISHED' }))
      .resolves.toMatchObject({ status: 'PUBLISHED' });
    expect(assertCanPublishJob).toHaveBeenCalledWith('owner', 'job-1');
  });
});
