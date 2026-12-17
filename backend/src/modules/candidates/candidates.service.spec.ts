import { CandidatesService } from './candidates.service';
import { ForbiddenException } from '@nestjs/common';
import type { PrismaService } from '../../database/prisma.service';
import type { UpdateCandidateSkillsDto } from './dto/update-candidate-skills.dto';

describe('CandidatesService job-seeking consent', () => {
  it.each([
    ['desiredTitle', null],
    ['desiredTitle', ''],
    ['desiredTitle', ' \t '],
    ['professionalSummary', null],
    ['professionalSummary', ''],
    ['professionalSummary', ' \t '],
  ] as const)(
    'withdraws sharing when %s is cleared to %p and stays off when refilled',
    async (field, value) => {
      const profile = {
        id: 'candidate',
        desiredTitle: 'Engineer',
        professionalSummary: 'Backend engineer',
        isProfilePublic: true,
        jobSeekingEnabled: true,
        jobSeekingUntil: new Date('2026-11-18'),
        jobSeekingEntitlementId: 'paid-entitlement',
      };
      const candidateProfile = {
        findUnique: jest.fn().mockImplementation(async () => ({ ...profile })),
        update: jest.fn().mockImplementation(async ({ data }) => {
          Object.assign(profile, data);
          return { ...profile };
        }),
      };
      const tx = { candidateProfile };
      const prisma = {
        candidateProfile,
        $transaction: jest.fn((fn: (client: typeof tx) => unknown) => fn(tx)),
      };
      const service = new CandidatesService(prisma as unknown as PrismaService);

      await service.updateProfile('user', { [field]: value });
      expect(profile).toMatchObject({
        isProfilePublic: false,
        jobSeekingEnabled: false,
        jobSeekingUntil: null,
        jobSeekingEntitlementId: null,
      });

      await service.updateProfile('user', {
        [field]: 'Updated professional info',
      });
      expect(profile.isProfilePublic).toBe(false);
      expect(profile.jobSeekingEnabled).toBe(false);
      expect(profile.jobSeekingEntitlementId).toBeNull();
    },
  );

  it('preserves sharing when required fields are omitted or updated with nonempty text', async () => {
    const update = jest.fn().mockResolvedValue({ id: 'candidate' });
    const tx = { candidateProfile: { update } };
    const prisma = {
      candidateProfile: {
        findUnique: jest.fn().mockResolvedValue({ id: 'candidate' }),
      },
      $transaction: jest.fn((fn: (client: typeof tx) => unknown) => fn(tx)),
    };
    const service = new CandidatesService(prisma as unknown as PrismaService);

    await service.updateProfile('user', { address: 'HCM' });
    await service.updateProfile('user', {
      desiredTitle: 'Senior Engineer',
      professionalSummary: 'Updated summary',
    });
    for (const [args] of update.mock.calls) {
      expect(args.data).not.toHaveProperty('jobSeekingEnabled');
      expect(args.data).not.toHaveProperty('jobSeekingEntitlementId');
      expect(args.data).not.toHaveProperty('isProfilePublic');
    }
  });
});

describe('CandidatesService profile provenance', () => {
  it('preserves unchanged extracted records and saves edited records as manual', async () => {
    const workExperience = {
      findMany: jest.fn().mockResolvedValue([{ id: 'extracted-keep' }]),
      deleteMany: jest.fn().mockResolvedValue({ count: 2 }),
      createMany: jest.fn().mockResolvedValue({ count: 1 }),
    };
    const tx = {
      candidateProfile: {
        update: jest.fn().mockResolvedValue({ id: 'candidate' }),
      },
      workExperience,
    };
    const prisma = {
      candidateProfile: {
        findUnique: jest.fn().mockResolvedValue({ id: 'candidate' }),
      },
      user: { update: jest.fn() },
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const service = new CandidatesService(prisma as unknown as PrismaService);

    await service.updateProfile('user', {
      workExperiences: [
        {
          id: 'extracted-keep',
          source: 'EXTRACTED',
          companyName: 'Keep Co',
          positionTitle: 'Engineer',
        },
        {
          id: 'extracted-edited',
          source: 'MANUAL',
          companyName: 'Edited Co',
          positionTitle: 'Senior Engineer',
        },
      ],
    });

    expect(workExperience.findMany).toHaveBeenCalledWith({
      where: {
        candidateProfileId: 'candidate',
        source: 'EXTRACTED',
        id: { in: ['extracted-keep'] },
      },
      select: { id: true },
    });
    expect(workExperience.deleteMany).toHaveBeenCalledWith({
      where: {
        candidateProfileId: 'candidate',
        OR: [
          { source: 'MANUAL' },
          { source: 'EXTRACTED', id: { notIn: ['extracted-keep'] } },
        ],
      },
    });
    expect(workExperience.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          candidateProfileId: 'candidate',
          source: 'MANUAL',
          resumeId: null,
          companyName: 'Edited Co',
        }),
      ],
    });
  });
});

describe('CandidatesService unified skill editing', () => {
  it('preserves untouched AI skills and promotes only candidate changes', async () => {
    const candidateSkill = {
      findMany: jest.fn().mockResolvedValue([
        {
          skillId: 'ai-unchanged',
          proficiencyLevel: 'INTERMEDIATE',
          isPrimary: false,
          source: 'EXTRACTED',
        },
        {
          skillId: 'ai-edited',
          proficiencyLevel: 'BEGINNER',
          isPrimary: false,
          source: 'EXTRACTED',
        },
        {
          skillId: 'ai-removed',
          proficiencyLevel: 'ADVANCED',
          isPrimary: false,
          source: 'EXTRACTED',
        },
        {
          skillId: 'manual-kept',
          proficiencyLevel: 'ADVANCED',
          isPrimary: true,
          source: 'SELF_DECLARED',
        },
        {
          skillId: 'verified',
          proficiencyLevel: 'EXPERT',
          isPrimary: true,
          source: 'VERIFIED',
        },
      ]),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      upsert: jest.fn().mockResolvedValue({}),
    };
    const tx = { candidateSkill };
    const prisma = {
      candidateProfile: {
        findUnique: jest.fn().mockResolvedValue({ id: 'candidate' }),
      },
      candidateSkill: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const service = new CandidatesService(prisma as unknown as PrismaService);

    await service.updateCandidateSkills('candidate', {
      skills: [
        {
          skillId: 'ai-unchanged',
          proficiencyLevel: 'INTERMEDIATE',
          isPrimary: false,
        },
        {
          skillId: 'ai-edited',
          proficiencyLevel: 'ADVANCED',
          isPrimary: true,
        },
        {
          skillId: 'manual-kept',
          proficiencyLevel: 'ADVANCED',
          isPrimary: true,
        },
        {
          skillId: 'new-skill',
          proficiencyLevel: 'BEGINNER',
          isPrimary: false,
        },
        {
          skillId: 'verified',
          proficiencyLevel: 'BEGINNER',
          isPrimary: false,
        },
      ],
    } as unknown as UpdateCandidateSkillsDto);

    expect(candidateSkill.deleteMany).toHaveBeenCalledWith({
      where: {
        candidateId: 'candidate',
        source: { in: ['EXTRACTED', 'SELF_DECLARED'] },
        skillId: {
          notIn: [
            'ai-unchanged',
            'ai-edited',
            'manual-kept',
            'new-skill',
            'verified',
          ],
        },
      },
    });
    expect(candidateSkill.upsert).toHaveBeenCalledTimes(3);
    expect(candidateSkill.upsert).toHaveBeenNthCalledWith(1, {
      where: {
        candidateId_skillId: {
          candidateId: 'candidate',
          skillId: 'ai-edited',
        },
      },
      update: {
        proficiencyLevel: 'ADVANCED',
        isPrimary: true,
        source: 'SELF_DECLARED',
        resumeId: null,
        isInferred: false,
        sourceText: null,
      },
      create: {
        candidateId: 'candidate',
        skillId: 'ai-edited',
        proficiencyLevel: 'ADVANCED',
        isPrimary: true,
        source: 'SELF_DECLARED',
      },
    });
    expect(candidateSkill.upsert).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: {
          candidateId_skillId: {
            candidateId: 'candidate',
            skillId: 'manual-kept',
          },
        },
      }),
    );
    expect(candidateSkill.upsert).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({
        where: {
          candidateId_skillId: {
            candidateId: 'candidate',
            skillId: 'new-skill',
          },
        },
      }),
    );
  });

  it('allows removing an AI skill but protects a verified skill', async () => {
    const candidateSkill = {
      findUnique: jest
        .fn()
        .mockResolvedValueOnce({ source: 'EXTRACTED' })
        .mockResolvedValueOnce({ source: 'VERIFIED' }),
      delete: jest.fn().mockResolvedValue({}),
    };
    const service = new CandidatesService({
      candidateSkill,
    } as unknown as PrismaService);

    await service.removeCandidateSkill('candidate', 'ai-skill');
    expect(candidateSkill.delete).toHaveBeenCalledWith({
      where: {
        candidateId_skillId: {
          candidateId: 'candidate',
          skillId: 'ai-skill',
        },
      },
    });

    await expect(
      service.removeCandidateSkill('candidate', 'verified-skill'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  describe('CandidatesService atomic profile update & education persistence (BUG-04, BUG-06)', () => {
    it('updates user atomically inside transaction and preserves education description, gpa, academicHonors', async () => {
      const userUpdate = jest.fn().mockResolvedValue({ id: 'user-1' });
      const candidateProfileUpdate = jest.fn().mockResolvedValue({ id: 'candidate-1' });
      const educationDeleteMany = jest.fn().mockResolvedValue({ count: 1 });
      const educationCreateMany = jest.fn().mockResolvedValue({ count: 1 });
      const educationFindMany = jest.fn().mockResolvedValue([]);

      const tx = {
        user: { update: userUpdate },
        candidateProfile: { update: candidateProfileUpdate },
        education: {
          deleteMany: educationDeleteMany,
          createMany: educationCreateMany,
          findMany: educationFindMany,
        },
      };

      const prisma = {
        candidateProfile: {
          findUnique: jest.fn().mockResolvedValue({ id: 'candidate-1' }),
        },
        user: {
          update: jest.fn(), // Should not be called outside transaction
        },
        $transaction: jest.fn().mockImplementation((callback) => callback(tx)),
      };

      const service = new CandidatesService(prisma as unknown as PrismaService);

      await service.updateProfile('user-1', {
        fullName: 'Nguyen Van A',
        phone: '0901234567',
        educations: [
          {
            schoolName: 'Bach Khoa University',
            major: 'Computer Science',
            degree: 'Bachelor',
            startDate: '2020-09-01',
            endDate: '2024-06-30',
            description: 'Major in Software Engineering with focus on distributed systems.',
            gpa: 3.85,
            gpaScale: 4.0,
            academicHonors: 'Summa Cum Laude',
            source: 'MANUAL',
          },
        ],
      });

      // BUG-06 verification: User update was executed within the transaction client (tx), not outside
      expect(prisma.user.update).not.toHaveBeenCalled();
      expect(userUpdate).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: { fullName: 'Nguyen Van A', phone: '0901234567' },
      });

      // BUG-04 verification: Education extra fields are persisted
      expect(educationCreateMany).toHaveBeenCalledWith({
        data: [
          expect.objectContaining({
            candidateProfileId: 'candidate-1',
            schoolName: 'Bach Khoa University',
            description: 'Major in Software Engineering with focus on distributed systems.',
            gpa: 3.85,
            gpaScale: 4.0,
            academicHonors: 'Summa Cum Laude',
          }),
        ],
      });
    });

    it('rejects profile update when expectedMinSalary is greater than expectedMaxSalary (BUG-14)', async () => {
      const prisma = {
        candidateProfile: {
          findUnique: jest.fn().mockResolvedValue({ id: 'candidate-1', userId: 'user-1' }),
        },
      };
      const service = new CandidatesService(prisma as unknown as PrismaService);

      await expect(
        service.updateProfile('user-1', {
          expectedMinSalary: 50000000,
          expectedMaxSalary: 20000000,
        }),
      ).rejects.toThrow('Mức lương kỳ vọng tối thiểu không thể lớn hơn mức lương tối đa.');
    });

    it('rejects profile update when work experience startDate is after endDate (BUG-14)', async () => {
      const prisma = {
        candidateProfile: {
          findUnique: jest.fn().mockResolvedValue({ id: 'candidate-1', userId: 'user-1' }),
        },
      };
      const service = new CandidatesService(prisma as unknown as PrismaService);

      await expect(
        service.updateProfile('user-1', {
          workExperiences: [
            {
              companyName: 'Tech Corp',
              positionTitle: 'Developer',
              startDate: '2024-01-01',
              endDate: '2023-01-01',
              isCurrent: false,
            },
          ],
        }),
      ).rejects.toThrow('Kinh nghiệm làm việc tại "Tech Corp": Ngày bắt đầu không thể sau ngày kết thúc.');
    });

    it('rejects profile update when education startDate is after endDate (BUG-14)', async () => {
      const prisma = {
        candidateProfile: {
          findUnique: jest.fn().mockResolvedValue({ id: 'candidate-1', userId: 'user-1' }),
        },
      };
      const service = new CandidatesService(prisma as unknown as PrismaService);

      await expect(
        service.updateProfile('user-1', {
          educations: [
            {
              schoolName: 'University of Science',
              startDate: '2024-09-01',
              endDate: '2020-06-30',
            },
          ],
        }),
      ).rejects.toThrow('Học vấn tại "University of Science": Ngày bắt đầu không thể sau ngày kết thúc.');
    });
  });

  describe('CandidatesService.getDashboard (BUG-17)', () => {
    it('accurately aggregates applications, upcoming interviews, active offers, and completeness', async () => {
      const now = new Date();
      const futureDate = new Date(now.getTime() + 86400000);

      const candidateProfile = {
        id: 'candidate-1',
        userId: 'user-1',
        fullName: 'Le Van B',
        email: 'b@example.com',
        phone: '0912345678',
        desiredTitle: 'Fullstack Engineer',
        professionalSummary: 'Passionate developer with 4 years experience.',
        primaryResumeId: 'resume-1',
        reliabilityScore: 95,
        isProfilePublic: true,
        jobSeekingEnabled: true,
        user: {
          fullName: 'Le Van B',
          email: 'b@example.com',
          phone: '0912345678',
          avatarUrl: 'https://example.com/avatar.jpg',
        },
        workExperiences: [
          {
            id: 'exp-1',
            companyName: 'Acme Corp',
            positionTitle: 'Backend Dev',
            startDate: new Date('2022-01-01'),
          },
        ],
        educations: [
          {
            id: 'edu-1',
            schoolName: 'Polytechnic University',
            degree: 'Bachelor',
            startDate: new Date('2018-09-01'),
          },
        ],
        candidateSkills: [
          { id: 'skill-1', skillId: 's1' },
          { id: 'skill-2', skillId: 's2' },
          { id: 'skill-3', skillId: 's3' },
        ],
      };

      const applications = [
        {
          id: 'app-1',
          currentStage: 'INTERVIEW_SCHEDULED',
          processingStatus: 'COMPLETED',
          appliedAt: new Date(now.getTime() - 172800000),
          job: {
            id: 'job-1',
            title: 'Senior Backend Engineer',
            location: 'Ho Chi Minh',
            recruiter: {
              company: { id: 'comp-1', name: 'Fintech Hub', logoUrl: null },
            },
          },
          interviews: [
            {
              id: 'int-1',
              title: 'Technical Interview',
              type: 'TECHNICAL',
              status: 'SCHEDULED',
              scheduledAt: futureDate,
              durationMinutes: 60,
              locationOrLink: 'https://meet.google.com/xyz',
              candidateResponse: 'ACCEPTED',
            },
          ],
          offer: null,
        },
        {
          id: 'app-2',
          currentStage: 'OFFERED',
          processingStatus: 'COMPLETED',
          appliedAt: new Date(now.getTime() - 259200000),
          job: {
            id: 'job-2',
            title: 'Lead Architect',
            location: 'Remote',
            recruiter: {
              company: { id: 'comp-2', name: 'Global Tech', logoUrl: null },
            },
          },
          interviews: [],
          offer: {
            id: 'offer-1',
            salary: 45000000,
            currency: 'VND',
            salaryPeriod: 'MONTHLY',
            status: 'PENDING',
            benefits: 'Full health insurance + annual bonus',
          },
        },
      ];

      const prisma = {
        candidateProfile: {
          findUnique: jest.fn().mockResolvedValue(candidateProfile),
        },
        application: {
          findMany: jest.fn().mockResolvedValue(applications),
        },
        talentInvitation: {
          count: jest.fn().mockResolvedValue(2),
        },
      };
      const notifications = {
        getUnreadSummary: jest.fn().mockResolvedValue({
          unreadCount: 1,
          applicationIdsWithUnread: new Set(['app-1']),
        }),
      };

      const service = new CandidatesService(
        prisma as unknown as PrismaService,
        notifications as never,
      );
      const dashboard = await service.getDashboard('user-1');
      expect(notifications.getUnreadSummary).toHaveBeenCalledWith('user-1');

      expect(dashboard.candidate.fullName).toBe('Le Van B');
      expect(dashboard.candidate.avatarUrl).toBe('https://example.com/avatar.jpg');
      expect(dashboard.summary.totalApplications).toBe(2);
      expect(dashboard.summary.activeApplications).toBe(2);
      expect(dashboard.summary.interviewsCount).toBe(1);
      expect(dashboard.summary.offersCount).toBe(1);
      expect(dashboard.summary.pendingInvitationsCount).toBe(2);
      expect(dashboard.summary.unreadNotificationsCount).toBe(1);
      expect(dashboard.upcomingInterviews).toHaveLength(1);
      expect(dashboard.upcomingInterviews[0].title).toBe('Technical Interview');
      expect(dashboard.activeOffers).toHaveLength(1);
      expect(dashboard.activeOffers[0].salary).toBe(45000000);
      expect(dashboard.profileCompleteness.score).toBe(100);
      expect(dashboard.profileCompleteness.tips).toHaveLength(0);
      expect(dashboard.recentApplications).toHaveLength(2);
      expect(dashboard.recentApplications[0].hasUnreadUpdate).toBe(true);
    });
  });

  describe('CandidatesService.getDashboard — offer hết hạn & stage đóng', () => {
    const mkApp = (id: string, stage: string, offer: unknown = null) => ({
      id,
      currentStage: stage,
      processingStatus: 'COMPLETED',
      appliedAt: new Date(),
      job: { id: `job-${id}`, title: id, location: 'HCM', recruiter: { company: null } },
      interviews: [],
      offer,
    });
    const run = async (applications: unknown[]) => {
      const prisma = {
        candidateProfile: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'c1', userId: 'u1', fullName: 'A', email: 'a@x.com',
            user: {}, workExperiences: [], educations: [], candidateSkills: [],
          }),
        },
        application: { findMany: jest.fn().mockResolvedValue(applications) },
        talentInvitation: { count: jest.fn().mockResolvedValue(0) },
      };
      const notifications = {
        getUnreadSummary: jest.fn().mockResolvedValue({
          unreadCount: 0,
          applicationIdsWithUnread: new Set(),
        }),
      };
      const service = new CandidatesService(
        prisma as unknown as PrismaService,
        notifications as never,
      );
      return service.getDashboard('u1');
    };
    const offer = (status: string, expiresAt: Date) => ({
      id: 'o', salary: 1, currency: 'VND', salaryPeriod: 'MONTHLY', status, benefits: null, expiresAt,
    });
    const past = new Date(Date.now() - 86400000);
    const future = new Date(Date.now() + 86400000);

    it('offer PENDING nhưng quá expiresAt: thẻ và cột cùng 0, ghi nhận 1 offer hết hạn', async () => {
      const d = await run([mkApp('a', 'OFFERED', offer('PENDING', past))]);
      expect(d.summary.offersCount).toBe(0);
      expect(d.summary.stageCounts.OFFERED).toBe(0);
      expect(d.summary.expiredOffersCount).toBe(1);
    });

    it('offer EXPIRED nhưng stage vẫn OFFERED: không tính actionable', async () => {
      const d = await run([mkApp('a', 'OFFERED', offer('EXPIRED', future))]);
      expect(d.summary.offersCount).toBe(0);
      expect(d.summary.stageCounts.OFFERED).toBe(0);
      expect(d.summary.expiredOffersCount).toBe(1);
    });

    it('offer ACCEPTED chờ ký hợp đồng: thẻ = cột = 1, tách nhóm, không tính hết hạn', async () => {
      const d = await run([mkApp('a', 'OFFERED', offer('ACCEPTED', past))]);
      expect(d.summary.offersCount).toBe(1);
      expect(d.summary.stageCounts.OFFERED).toBe(1);
      expect(d.summary.pendingOffersCount).toBe(0);
      expect(d.summary.acceptedOffersAwaitingContractCount).toBe(1);
      expect(d.summary.expiredOffersCount).toBe(0);
    });

    it('dữ liệu 8 đơn: cột + badge + hết hạn = tổng', async () => {
      const d = await run([
        mkApp('1', 'HIRED'), mkApp('2', 'HIRED'), mkApp('3', 'HIRED'),
        mkApp('4', 'OFFERED', offer('ACCEPTED', past)),
        mkApp('5', 'WITHDRAWN'),
        mkApp('6', 'REJECTED'), mkApp('7', 'REJECTED'), mkApp('8', 'REJECTED'),
      ]);
      const c = d.summary.stageCounts;
      const total = Object.values(c).reduce((a, b) => a + b, 0) + d.summary.expiredOffersCount;
      expect(total).toBe(8);
      expect(d.summary.offersCount).toBe(c.OFFERED);
    });

    it('offer còn hạn: thẻ và cột cùng 1', async () => {
      const d = await run([mkApp('a', 'OFFERED', offer('PENDING', future))]);
      expect(d.summary.offersCount).toBe(1);
      expect(d.summary.stageCounts.OFFERED).toBe(1);
      expect(d.summary.expiredOffersCount).toBe(0);
    });

    it('đếm REJECTED/WITHDRAWN trong stageCounts', async () => {
      const d = await run([
        mkApp('a', 'REJECTED'), mkApp('b', 'REJECTED'), mkApp('c', 'WITHDRAWN'), mkApp('d', 'HIRED'),
      ]);
      expect(d.summary.stageCounts.REJECTED).toBe(2);
      expect(d.summary.stageCounts.WITHDRAWN).toBe(1);
      expect(d.summary.stageCounts.HIRED).toBe(1);
    });
  });
});
