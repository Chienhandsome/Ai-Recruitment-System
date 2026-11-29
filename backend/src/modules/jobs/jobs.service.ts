import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  ConflictException,
  Logger,
  Optional,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../../database/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CreateJobDto } from './dto/create-job.dto';
import { UpdateJobDto } from './dto/update-job.dto';
import { QueryJobDto } from './dto/query-job.dto';
import { AdjustJobQuotaDto } from './dto/adjust-job-quota.dto';
import { ExtendJobExpiryDto } from './dto/extend-job-expiry.dto';
import { Prisma, JobStatus, JobCloseReason, ApplicationStage } from '@prisma/client';
import { QueryCandidateJobDto } from './dto/query-candidate-job.dto';
import { EntitlementsService } from '../billing/entitlements.service';
import { JobCacheService } from '../../infrastructure/cache/job-cache.service';

const candidateJobListInclude = {
  recruiter: {
    select: {
      company: {
        select: {
          id: true,
          name: true,
          logoUrl: true,
          website: true,
          address: true,
          description: true,
        },
      },
    },
  },
  department: { select: { id: true, name: true } },
  category: { select: { id: true, name: true, slug: true } },
  jobSkills: {
    select: {
      requirementType: true,
      skill: { select: { id: true, name: true } },
    },
  },
  _count: {
    select: { applications: true },
  },
} satisfies Prisma.JobPostingInclude;

const candidateJobDetailInclude = {
  ...candidateJobListInclude,
  jobCertificates: {
    select: {
      id: true,
      certificateName: true,
      requirementType: true,
    },
  },
  jobLanguages: {
    select: {
      id: true,
      language: true,
      proficiency: true,
      requirementType: true,
    },
  },
} satisfies Prisma.JobPostingInclude;

type CandidateJobListRecord = Prisma.JobPostingGetPayload<{
  include: typeof candidateJobListInclude;
}>;

type CandidateJobDetailRecord = Prisma.JobPostingGetPayload<{
  include: typeof candidateJobDetailInclude;
}>;

@Injectable()
export class JobsService {
  private readonly logger = new Logger(JobsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationsService: NotificationsService,
    private readonly entitlements: EntitlementsService,
    @Optional() private readonly jobCache?: JobCacheService,
  ) {}

  private async getRecruiterProfile(userId: string) {
    const profile = await this.prisma.recruiterProfile.findUnique({
      where: { userId },
    });
    if (!profile) {
      throw new ForbiddenException('User is not a valid recruiter');
    }
    return profile;
  }

  private generateJobCode(): string {
    const datePart = new Date().toISOString().slice(2, 7).replace('-', ''); // e.g. 2607
    const randomPart = Math.floor(1000 + Math.random() * 9000); // 4 digits
    return `JOB-${datePart}-${randomPart}`;
  }

  async getJobCategories() {
    const load = async () => ({
      value: await this.prisma.jobCategory.findMany({
        orderBy: { name: 'asc' },
      }),
    });
    return this.jobCache
      ? this.jobCache.remember('categories', 'all', 30 * 60 * 1000, load)
      : (await load()).value;
  }

  private assertJobContent(input: {
    title?: string | null;
    description?: string | null;
    minSalary?: number | null;
    maxSalary?: number | null;
  }) {
    if (input.title !== undefined && !input.title?.trim()) {
      throw new BadRequestException('Tiêu đề tin tuyển dụng là bắt buộc.');
    }
    if (input.description !== undefined && !input.description?.trim()) {
      throw new BadRequestException('Mô tả công việc là bắt buộc.');
    }
    const min = input.minSalary;
    const max = input.maxSalary;
    if (min != null && min < 0) {
      throw new BadRequestException('Lương tối thiểu không được âm.');
    }
    if (min != null && max != null && min > max) {
      throw new BadRequestException(
        'Lương tối thiểu không được lớn hơn lương tối đa.',
      );
    }
  }

  async create(userId: string, dto: CreateJobDto) {
    this.assertJobContent(dto);
    const recruiter = await this.getRecruiterProfile(userId);
    await this.entitlements.assertCanCreateJob(userId);

    // Prepare skills data if provided
    const skillsData =
      dto.skills?.map((s) => ({
        skillId: s.skillId,
        requirementType: s.requirementType,
      })) || [];

    // Prepare certs data if provided
    const certsData =
      dto.certificates?.map((c) => ({
        certificateName: c.certificateName,
        requirementType: c.requirementType,
      })) || [];

    // Prepare languages data if provided
    const languagesData =
      dto.languages?.map((l) => ({
        language: l.language,
        proficiency: l.proficiency ?? null,
        requirementType: l.requirementType,
      })) || [];

    // Ensure job code is unique
    let jobCode = this.generateJobCode();
    let isUnique = false;
    while (!isUnique) {
      const existing = await this.prisma.jobPosting.findUnique({
        where: { jobCode },
      });
      if (!existing) {
        isUnique = true;
      } else {
        jobCode = this.generateJobCode();
      }
    }

    // [FIX]: Validate category existence before creating a job
    // This prevents Prisma P2003 Foreign Key Constraint violation if frontend sends a stale or invalid categoryId
    if (dto.categoryId) {
      const category = await this.prisma.jobCategory.findUnique({
        where: { id: dto.categoryId },
      });
      if (!category) {
        throw new BadRequestException(
          `Category with ID ${dto.categoryId} does not exist`,
        );
      }
    }

    try {
      return await this.prisma.jobPosting.create({
        data: {
          jobCode,
          title: dto.title,
          recruiterId: recruiter.id,
          departmentId: dto.departmentId,
          description: dto.description,
          requirements: dto.requirements,
          benefits: dto.benefits,
          employmentType: dto.employmentType,
          experienceLevel: dto.experienceLevel,
          minSalary: dto.minSalary,
          maxSalary: dto.maxSalary,
          currency: dto.currency,
          location: dto.location,
          workingModel: dto.workingModel,
          requiresProofOfWork: dto.requiresProofOfWork,
          proofOfWorkType: dto.proofOfWorkType,
          categoryId: dto.categoryId,
          expiryDate: dto.expiryDate ? new Date(dto.expiryDate) : undefined,
          requiredExperienceYears: dto.requiredExperienceYears,
          levelRequirementMode: dto.levelRequirementMode,
          autoShortlistThreshold: dto.autoShortlistThreshold,
          autoRejectThreshold: dto.autoRejectThreshold,
          rejectOnMissingMandatory: dto.rejectOnMissingMandatory,
          skillWeight: dto.skillWeight,
          experienceWeight: dto.experienceWeight,
          educationWeight: dto.educationWeight,
          otherWeight: dto.otherWeight,
          targetHires: dto.targetHires ?? 1,
          autoCloseOnQuota: dto.autoCloseOnQuota ?? true,
          closeReason: null,
          status: JobStatus.DRAFT,
          jobSkills: {
            create: skillsData,
          },
          jobCertificates: {
            create: certsData,
          },
          jobLanguages: {
            create: languagesData,
          },
        },
        include: {
          department: true,
          category: true,
          jobSkills: {
            include: { skill: true },
          },
          jobCertificates: true,
          jobLanguages: true,
          applications: {
            include: {
              aiMatchingResults: { take: 1, orderBy: { version: 'desc' } },
              candidate: {
                include: {
                  user: {
                    select: {
                      id: true,
                      email: true,
                      fullName: true,
                      avatarUrl: true,
                      phone: true,
                    },
                  },
                },
              },
            },
            orderBy: {
              appliedAt: 'desc',
            },
          },
        },
      });
    } catch (error: unknown) {
      console.error('CREATE JOB ERROR:', error);
      const message = error instanceof Error ? error.message : 'Unknown error';
      throw new BadRequestException(
        `Failed to create job due to DB error: ${message}`,
      );
    }
  }

  async findAll(userId: string, query: QueryJobDto) {
    const recruiter = await this.getRecruiterProfile(userId);

    // If recruiter belongs to a company, they should see all jobs from all recruiters in that company
    // If not, they only see their own jobs
    let recruiterIds: string[] = [recruiter.id];

    if (recruiter.companyId) {
      const peers = await this.prisma.recruiterProfile.findMany({
        where: { companyId: recruiter.companyId },
        select: { id: true },
      });
      recruiterIds = peers.map((p) => p.id);
    }

    const {
      search,
      departmentId,
      status,
      employmentType,
      page = 1,
      limit = 10,
    } = query;
    const skip = (page - 1) * limit;

    const where: Prisma.JobPostingWhereInput = {
      recruiterId: { in: recruiterIds },
    };

    if (search) {
      where.OR = [
        { title: { contains: search, mode: 'insensitive' } },
        { jobCode: { contains: search, mode: 'insensitive' } },
      ];
    }
    if (departmentId) where.departmentId = departmentId;
    if (status) where.status = status;
    if (employmentType) where.employmentType = employmentType;

    const [total, items] = await Promise.all([
      this.prisma.jobPosting.count({ where }),
      this.prisma.jobPosting.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          department: true,
          category: true,
          _count: {
            select: { applications: true },
          },
          applications: {
            where: { currentStage: ApplicationStage.HIRED },
            select: { id: true },
          },
        },
      }),
    ]);

    const mappedItems = items.map((job) => {
      const hiredCount = job.applications?.length ?? 0;
      const { applications, ...rest } = job;
      return {
        ...rest,
        hiredCount,
      };
    });

    return {
      data: mappedItems,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async findCandidateJobs(query: QueryCandidateJobDto) {
    const hasExtendedFilters =
      query.experienceLevel !== undefined ||
      query.minSalary !== undefined ||
      query.maxSalary !== undefined ||
      query.sort !== undefined;
    const identity = JSON.stringify(
      hasExtendedFilters
        ? [
            query.search?.trim() || '',
            query.categoryId || '',
            query.employmentType || '',
            query.workingModel || '',
            query.location?.trim() || '',
            query.page ?? 1,
            query.limit ?? 12,
            query.experienceLevel || '',
            query.minSalary ?? '',
            query.maxSalary ?? '',
            query.sort || 'newest',
          ]
        : [
            query.search?.trim() || '',
            query.categoryId || '',
            query.employmentType || '',
            query.workingModel || '',
            query.location?.trim() || '',
            query.page ?? 1,
            query.limit ?? 12,
          ],
    );
    const load = () => this.loadCandidateJobs(query);
    return this.jobCache
      ? this.jobCache.remember('jobs', identity, 30_000, load)
      : (await load()).value;
  }

  private async loadCandidateJobs(query: QueryCandidateJobDto) {
    const {
      search,
      categoryId,
      employmentType,
      workingModel,
      experienceLevel,
      minSalary,
      maxSalary,
      sort,
      location,
      page = 1,
      limit = 12,
    } = query;
    const now = new Date();
    const where: Prisma.JobPostingWhereInput = {
      status: JobStatus.PUBLISHED,
      OR: [{ expiryDate: null }, { expiryDate: { gt: now } }],
    };

    if (search?.trim()) {
      const term = search.trim();
      where.AND = [
        {
          OR: [
            { title: { contains: term, mode: 'insensitive' } },
            {
              recruiter: {
                company: { name: { contains: term, mode: 'insensitive' } },
              },
            },
            {
              jobSkills: {
                some: {
                  skill: { name: { contains: term, mode: 'insensitive' } },
                },
              },
            },
          ],
        },
      ];
    }
    if (categoryId) where.categoryId = categoryId;
    if (employmentType) where.employmentType = employmentType;
    if (workingModel) where.workingModel = workingModel;
    if (experienceLevel) where.experienceLevel = experienceLevel;
    if (minSalary !== undefined) where.minSalary = { gte: minSalary };
    if (maxSalary !== undefined) where.maxSalary = { lte: maxSalary };
    if (location?.trim()) {
      where.location = { contains: location.trim(), mode: 'insensitive' };
    }

    const orderBy: Prisma.JobPostingOrderByWithRelationInput[] =
      sort === 'salary_desc'
        ? [{ maxSalary: 'desc' }, { publishedAt: 'desc' }, { createdAt: 'desc' }]
        : [{ publishedAt: 'desc' }, { createdAt: 'desc' }];

    const [total, jobs, expiry] = await Promise.all([
      this.prisma.jobPosting.count({ where }),
      this.prisma.jobPosting.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy,
        include: candidateJobListInclude,
      }),
      // Includes off-page jobs: their expiration also changes totals/pages.
      this.prisma.jobPosting.aggregate({ where, _min: { expiryDate: true } }),
    ]);

    return {
      expiresAt: expiry._min.expiryDate?.getTime(),
      value: {
        data: jobs.map((job) => this.toCandidateJobSummary(job)),
        meta: {
          total,
          page,
          limit,
          totalPages: Math.ceil(total / limit),
        },
      },
    };
  }

  private async getCandidateIdOrThrow(userId: string) {
    const candidate = await this.prisma.candidateProfile.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!candidate) {
      throw new NotFoundException('Không tìm thấy hồ sơ ứng viên.');
    }
    return candidate.id;
  }

  async listSavedJobs(userId: string) {
    const candidateId = await this.getCandidateIdOrThrow(userId);
    const rows = await this.prisma.savedJob.findMany({
      where: { candidateId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { job: { include: candidateJobListInclude } },
    });
    return {
      data: rows
        .filter((row) => row.job.status === JobStatus.PUBLISHED)
        .map((row) => ({
          ...this.toCandidateJobSummary(row.job),
          savedAt: row.createdAt,
        })),
      ids: rows.map((row) => row.jobId),
    };
  }

  async listSavedJobIds(userId: string) {
    const candidateId = await this.getCandidateIdOrThrow(userId);
    const rows = await this.prisma.savedJob.findMany({
      where: { candidateId },
      select: { jobId: true },
    });
    return { ids: rows.map((row) => row.jobId) };
  }

  async saveJob(userId: string, jobId: string) {
    const candidateId = await this.getCandidateIdOrThrow(userId);
    const job = await this.prisma.jobPosting.findFirst({
      where: { id: jobId, status: JobStatus.PUBLISHED },
      select: { id: true },
    });
    if (!job) {
      throw new NotFoundException('Tin tuyển dụng không tồn tại hoặc không còn mở.');
    }
    await this.prisma.savedJob.upsert({
      where: { candidateId_jobId: { candidateId, jobId } },
      create: { candidateId, jobId },
      update: {},
    });
    return { saved: true };
  }

  async unsaveJob(userId: string, jobId: string) {
    const candidateId = await this.getCandidateIdOrThrow(userId);
    await this.prisma.savedJob.deleteMany({ where: { candidateId, jobId } });
    return { saved: false };
  }

  async findRecommendedCandidateJobs(
    userId: string,
    query: QueryCandidateJobDto,
  ) {
    const profile = await this.prisma.candidateProfile.findUnique({
      where: { userId },
      include: {
        candidateSkills: {
          include: { skill: true },
        },
      },
    });

    if (
      !profile ||
      (profile.candidateSkills.length === 0 && !profile.desiredTitle?.trim())
    ) {
      return this.findCandidateJobs(query);
    }

    const candidateSkillIds = new Set(
      profile.candidateSkills.map((cs) => cs.skillId),
    );
    const candidateSkillNames = profile.candidateSkills.map((cs) =>
      cs.skill.name.toLowerCase().trim(),
    );
    const candidateSkillNormalized = profile.candidateSkills.map((cs) =>
      cs.skill.normalizedName.toLowerCase().trim(),
    );
    const desiredTitleLower = (profile.desiredTitle || '').toLowerCase().trim();

    const mobileKeywords = [
      'react native',
      'react-native',
      'mobile',
      'flutter',
      'ios',
      'android',
      'swift',
      'kotlin',
    ];
    const frontendKeywords = [
      'frontend',
      'front-end',
      'front end',
      'react',
      'reactjs',
      'vue',
      'vuejs',
      'angular',
      'nextjs',
      'web',
    ];
    const softwareKeywords = [
      'developer',
      'engineer',
      'lập trình',
      'software',
      'fullstack',
      'backend',
      'tester',
      'qa',
      'devops',
    ];

    const isCandidateMobile =
      candidateSkillNormalized.some((s) =>
        mobileKeywords.some((k) => s.includes(k) || k.includes(s)),
      ) ||
      candidateSkillNames.some((s) =>
        mobileKeywords.some((k) => s.includes(k) || k.includes(s)),
      ) ||
      mobileKeywords.some((k) => desiredTitleLower.includes(k));

    const isCandidateFrontend =
      candidateSkillNormalized.some((s) =>
        frontendKeywords.some((k) => s.includes(k) || k.includes(s)),
      ) ||
      candidateSkillNames.some((s) =>
        frontendKeywords.some((k) => s.includes(k) || k.includes(s)),
      ) ||
      frontendKeywords.some((k) => desiredTitleLower.includes(k));

    const {
      search,
      categoryId,
      employmentType,
      workingModel,
      experienceLevel,
      minSalary,
      maxSalary,
      location,
      page = 1,
      limit = 12,
    } = query;

    const now = new Date();
    const where: Prisma.JobPostingWhereInput = {
      status: JobStatus.PUBLISHED,
      OR: [{ expiryDate: null }, { expiryDate: { gt: now } }],
      applications: { none: { candidateId: profile.id } },
    };

    if (search?.trim()) {
      const term = search.trim();
      where.AND = [
        {
          OR: [
            { title: { contains: term, mode: 'insensitive' } },
            {
              recruiter: {
                company: { name: { contains: term, mode: 'insensitive' } },
              },
            },
            {
              jobSkills: {
                some: {
                  skill: { name: { contains: term, mode: 'insensitive' } },
                },
              },
            },
          ],
        },
      ];
    }
    if (categoryId) where.categoryId = categoryId;
    if (employmentType) where.employmentType = employmentType;
    if (workingModel) where.workingModel = workingModel;
    if (experienceLevel) where.experienceLevel = experienceLevel;
    if (minSalary !== undefined) where.minSalary = { gte: minSalary };
    if (maxSalary !== undefined) where.maxSalary = { lte: maxSalary };
    if (location?.trim()) {
      where.location = { contains: location.trim(), mode: 'insensitive' };
    }

    const jobs = await this.prisma.jobPosting.findMany({
      where,
      include: candidateJobListInclude,
      orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
      take: 100,
    });

    const scoredJobs = jobs
      .map((job) => {
        let skillScore = 0;
        const matchedSkills: string[] = [];

        // 1. Skill scoring (max 55)
        for (const js of job.jobSkills) {
          const isMandatory = js.requirementType === 'MANDATORY';
          const skillNameLower = js.skill.name.toLowerCase().trim();
          const skillId = js.skill.id;

          const isDirectMatch =
            candidateSkillIds.has(skillId) ||
            candidateSkillNames.includes(skillNameLower) ||
            candidateSkillNormalized.includes(skillNameLower);

          if (isDirectMatch) {
            matchedSkills.push(js.skill.name);
            skillScore += isMandatory ? 18 : 10;
          } else {
            const isAffinityMatch = candidateSkillNames.some((csName) => {
              if (
                csName.includes('react native') &&
                (skillNameLower === 'react' || skillNameLower === 'mobile')
              ) {
                return true;
              }
              if (
                csName === 'react' &&
                skillNameLower.includes('react native')
              ) {
                return true;
              }
              if (
                csName === 'typescript' &&
                skillNameLower === 'javascript'
              ) {
                return true;
              }
              return false;
            });

            if (isAffinityMatch) {
              skillScore += 6;
            }
          }
        }
        skillScore = Math.min(skillScore, 55);

        // 2. Title & Specialty relevance scoring (max 35)
        let titleScore = 0;
        const jobTitleLower = job.title.toLowerCase();

        const jobIsMobile = mobileKeywords.some((k) =>
          jobTitleLower.includes(k),
        );
        const jobIsFrontend = frontendKeywords.some((k) =>
          jobTitleLower.includes(k),
        );
        const jobIsSoftware = softwareKeywords.some((k) =>
          jobTitleLower.includes(k),
        );

        if (isCandidateMobile) {
          if (jobIsMobile) {
            titleScore += 35;
          } else if (jobIsFrontend) {
            titleScore += 22;
          } else if (jobIsSoftware) {
            titleScore += 10;
          }
        } else if (isCandidateFrontend) {
          if (jobIsFrontend) {
            titleScore += 35;
          } else if (jobIsMobile) {
            titleScore += 22;
          } else if (jobIsSoftware) {
            titleScore += 10;
          }
        } else if (desiredTitleLower) {
          if (
            jobTitleLower.includes(desiredTitleLower) ||
            desiredTitleLower.includes(jobTitleLower)
          ) {
            titleScore += 35;
          } else {
            const desiredWords = desiredTitleLower
              .split(/\s+/)
              .filter((w) => w.length > 2);
            const matchedWordCount = desiredWords.filter((w) =>
              jobTitleLower.includes(w),
            ).length;
            if (matchedWordCount > 0) {
              titleScore += Math.min(matchedWordCount * 12, 30);
            }
          }
        }

        // 3. Category alignment scoring (max 10)
        let categoryScore = 0;
        const categorySlug = job.category?.slug?.toLowerCase() || '';
        const categoryName = job.category?.name?.toLowerCase() || '';
        const isItCategory =
          categorySlug === 'it-software' ||
          categoryName.includes('công nghệ') ||
          categoryName.includes('phần mềm');

        if (isItCategory) {
          if (
            isCandidateMobile ||
            isCandidateFrontend ||
            desiredTitleLower.includes('developer') ||
            desiredTitleLower.includes('engineer') ||
            desiredTitleLower.includes('lập trình')
          ) {
            categoryScore = 10;
          }
        }

        // 4. Working model & Salary overlap bonus
        let preferenceBonus = 0;
        if (
          profile.preferredModel &&
          job.workingModel === profile.preferredModel
        ) {
          preferenceBonus += 8;
        }
        if (profile.expectedMinSalary != null) {
          const expectedMin = Number(profile.expectedMinSalary);
          const expectedMax =
            profile.expectedMaxSalary != null
              ? Number(profile.expectedMaxSalary)
              : null;
          const jobMin = job.minSalary != null ? Number(job.minSalary) : null;
          const jobMax = job.maxSalary != null ? Number(job.maxSalary) : null;
          const salaryOverlaps =
            (jobMax != null &&
              jobMax >= expectedMin &&
              (expectedMax == null || (jobMin ?? 0) <= expectedMax)) ||
            (jobMax == null && jobMin != null && jobMin >= expectedMin);
          if (salaryOverlaps) {
            preferenceBonus += 8;
          }
        }

        const rawScore =
          skillScore + titleScore + categoryScore + preferenceBonus;
        const matchScore = Math.min(Math.round(rawScore), 98);

        return {
          ...this.toCandidateJobSummary(job),
          matchScore,
          matchedSkills: Array.from(new Set(matchedSkills)),
        };
      })
      .filter((job) => job.matchScore >= 15);

    scoredJobs.sort((a, b) => b.matchScore - a.matchScore);

    const total = scoredJobs.length;
    const paginatedData = scoredJobs.slice((page - 1) * limit, page * limit);

    return {
      data: paginatedData,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async findCandidateJobById(id: string, userId?: string | null) {
    const job = await this.prisma.jobPosting.findFirst({
      where: {
        id,
        status: JobStatus.PUBLISHED,
        OR: [{ expiryDate: null }, { expiryDate: { gt: new Date() } }],
      },
      include: candidateJobDetailInclude,
    });

    if (!job) {
      throw new NotFoundException('Job posting is unavailable');
    }

    let application = null;

    if (userId) {
      const profile = await this.prisma.candidateProfile.findUnique({
        where: { userId },
        select: { id: true },
      });

      if (profile) {
        const app = await this.prisma.application.findUnique({
          where: {
            jobId_candidateId: {
              jobId: id,
              candidateId: profile.id,
            },
          },
          select: {
            id: true,
            processingStatus: true,
            currentStage: true,
            appliedAt: true,
          },
        });

        if (app) {
          application = {
            id: app.id,
            processingStatus: app.processingStatus,
            currentStage: app.currentStage,
            appliedAt: app.appliedAt,
          };
        }
      }
    }

    return {
      ...this.toCandidateJobSummary(job),
      description: job.description,
      requirements: job.requirements,
      benefits: job.benefits,
      requiredExperienceYears: job.requiredExperienceYears,
      levelRequirementMode: job.levelRequirementMode,
      requiresProofOfWork: job.requiresProofOfWork,
      proofOfWorkType: job.proofOfWorkType,
      certificates: job.jobCertificates.map((certificate) => ({
        id: certificate.id,
        name: certificate.certificateName,
        requirementType: certificate.requirementType,
      })),
      languages: (job.jobLanguages ?? []).map((lang) => ({
        id: lang.id,
        language: lang.language,
        proficiency: lang.proficiency,
        requirementType: lang.requirementType,
      })),
      hasApplied: !!application,
      application,
      similarJobs: (
        await this.prisma.jobPosting.findMany({
          where: {
            id: { not: id },
            status: JobStatus.PUBLISHED,
            OR: [{ expiryDate: null }, { expiryDate: { gt: new Date() } }],
            ...(job.categoryId ? { categoryId: job.categoryId } : {}),
          },
          include: candidateJobListInclude,
          orderBy: { publishedAt: 'desc' },
          take: 4,
        })
      ).map((sj) => this.toCandidateJobSummary(sj)),
    };
  }

  private toCandidateJobSummary(
    job: CandidateJobListRecord | CandidateJobDetailRecord,
  ) {
    const rawCompany = job.recruiter.company;
    const isVerified = Boolean(
      rawCompany?.website || (rawCompany?.address && rawCompany?.description),
    );
    const applicantCount = (job as any)._count?.applications ?? 0;
    const isHot = Boolean(
      job.publishedAt &&
        Date.now() - new Date(job.publishedAt).getTime() < 14 * 86400000 &&
        applicantCount >= 2,
    );

    return {
      id: job.id,
      jobCode: job.jobCode,
      title: job.title,
      company: rawCompany
        ? {
            id: rawCompany.id,
            name: rawCompany.name,
            logoUrl: rawCompany.logoUrl,
            website: rawCompany.website,
            address: rawCompany.address,
            description: rawCompany.description,
            isVerified,
          }
        : null,
      department: job.department,
      category: job.category,
      employmentType: job.employmentType,
      experienceLevel: job.experienceLevel,
      workingModel: job.workingModel,
      location: job.location,
      minSalary: job.minSalary === null ? null : Number(job.minSalary),
      maxSalary: job.maxSalary === null ? null : Number(job.maxSalary),
      currency: job.currency,
      publishedAt: job.publishedAt ?? job.createdAt,
      expiryDate: job.expiryDate,
      applicantCount,
      isHot,
      skills: job.jobSkills.map((jobSkill) => ({
        id: jobSkill.skill.id,
        name: jobSkill.skill.name,
        requirementType: jobSkill.requirementType,
      })),
    };
  }

  async findOne(userId: string, id: string) {
    const recruiter = await this.getRecruiterProfile(userId);
    const job = await this.prisma.jobPosting.findUnique({
      where: { id },
      include: {
        recruiter: { select: { userId: true } },
        department: true,
        category: true,
        jobSkills: {
          include: { skill: true },
        },
        jobCertificates: true,
        jobLanguages: true,
        _count: {
          select: { applications: true },
        },
        applications: {
          select: {
            id: true,
            currentStage: true,
          },
        },
      },
    });

    if (!job) {
      throw new NotFoundException('Job posting not found');
    }

    // Verify company scope
    if (recruiter.companyId) {
      const jobRecruiter = await this.prisma.recruiterProfile.findUnique({
        where: { id: job.recruiterId },
        select: { companyId: true },
      });
      if (jobRecruiter?.companyId !== recruiter.companyId) {
        throw new ForbiddenException(
          'You do not have access to this job posting',
        );
      }
    } else if (job.recruiterId !== recruiter.id) {
      throw new ForbiddenException(
        'You do not have access to this job posting',
      );
    }

    const hiredCount = job.applications.filter(
      (app) => app.currentStage === ApplicationStage.HIRED,
    ).length;

    return {
      ...job,
      hiredCount,
    };
  }

  private async updateModeratedJob(args: Prisma.JobPostingUpdateArgs) {
    try {
      return await this.prisma.jobPosting.update(args);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new ConflictException('Tin vừa thay đổi. Hãy tải lại rồi thử lại.');
      }
      throw error;
    }
  }

  private canRecruiterTransition(from: JobStatus, to: JobStatus) {
    switch (from) {
      case JobStatus.DRAFT:
      case JobStatus.CHANGES_REQUESTED:
        return to === JobStatus.PENDING_REVIEW;
      case JobStatus.PENDING_REVIEW:
        return to === JobStatus.DRAFT;
      case JobStatus.PUBLISHED:
        return to === JobStatus.PAUSED || to === JobStatus.CLOSED;
      case JobStatus.PAUSED:
        return to === JobStatus.PUBLISHED || to === JobStatus.CLOSED;
      case JobStatus.CLOSED:
        return to === JobStatus.PUBLISHED || to === JobStatus.PENDING_REVIEW;
      default:
        return false;
    }
  }

  async update(userId: string, id: string, dto: UpdateJobDto) {
    const job = await this.findOne(userId, id);
    const touchesSalary =
      dto.minSalary !== undefined || dto.maxSalary !== undefined;
    this.assertJobContent({
      title: dto.title,
      description: dto.description,
      // Status-only updates (close/pause/submit) must not be blocked by
      // salary values saved before validation existed.
      minSalary: !touchesSalary
        ? undefined
        : dto.minSalary !== undefined
          ? dto.minSalary
          : job.minSalary == null
            ? null
            : Number(job.minSalary),
      maxSalary: !touchesSalary
        ? undefined
        : dto.maxSalary !== undefined
          ? dto.maxSalary
          : job.maxSalary == null
            ? null
            : Number(job.maxSalary),
    });

    const updateData: Prisma.JobPostingUncheckedUpdateInput = {
      title: dto.title,
      departmentId: dto.departmentId,
      description: dto.description,
      requirements: dto.requirements,
      benefits: dto.benefits,
      employmentType: dto.employmentType,
      experienceLevel: dto.experienceLevel,
      minSalary: dto.minSalary,
      maxSalary: dto.maxSalary,
      currency: dto.currency,
      location: dto.location,
      workingModel: dto.workingModel,
      requiresProofOfWork: dto.requiresProofOfWork,
      proofOfWorkType: dto.proofOfWorkType,
      categoryId: dto.categoryId,
      expiryDate: dto.expiryDate ? new Date(dto.expiryDate) : undefined,
      requiredExperienceYears: dto.requiredExperienceYears,
      levelRequirementMode: dto.levelRequirementMode,
      autoShortlistThreshold: dto.autoShortlistThreshold,
      autoRejectThreshold: dto.autoRejectThreshold,
      rejectOnMissingMandatory: dto.rejectOnMissingMandatory,
      skillWeight: dto.skillWeight,
      experienceWeight: dto.experienceWeight,
      educationWeight: dto.educationWeight,
      otherWeight: dto.otherWeight,
    };

    if (dto.targetHires !== undefined) {
      updateData.targetHires = dto.targetHires;
    }
    if (dto.autoCloseOnQuota !== undefined) {
      updateData.autoCloseOnQuota = dto.autoCloseOnQuota;
    }


    const publicFields = [
      'title', 'departmentId', 'description', 'requirements', 'benefits', 'employmentType',
      'experienceLevel', 'minSalary', 'maxSalary', 'currency', 'location', 'workingModel',
      'requiresProofOfWork', 'proofOfWorkType', 'categoryId', 'requiredExperienceYears',
      'levelRequirementMode',
    ] as const;
    const scalarChange = publicFields.some((field) =>
      dto[field] !== undefined && String(dto[field] ?? '') !== String(job[field] ?? ''),
    );
    const listChanged = <T>(submitted: readonly T[] | undefined, previous: string[], key: (value: T) => string) =>
      submitted !== undefined && JSON.stringify(submitted.map(key).sort()) !== JSON.stringify(previous.sort());
    const skillKey = (row: { skillId: string; requirementType: string }) => JSON.stringify([row.skillId, row.requirementType]);
    const certificateKey = (row: { certificateName: string; requirementType: string }) => JSON.stringify([row.certificateName, row.requirementType]);
    const languageKey = (row: { language: string; requirementType: string; proficiency?: string | null }) =>
      JSON.stringify([row.language, row.requirementType, row.proficiency ?? null]);
    const revisesContent = scalarChange
      || (dto.skills !== undefined && listChanged(dto.skills, job.jobSkills.map(skillKey), skillKey))
      || (dto.certificates !== undefined && listChanged(dto.certificates, job.jobCertificates.map(certificateKey), certificateKey))
      || (dto.languages !== undefined && listChanged(dto.languages, job.jobLanguages.map(languageKey), languageKey));
    if (job.status === JobStatus.PENDING_REVIEW && revisesContent) {
      throw new ConflictException('Hãy rút tin khỏi hàng đợi trước khi chỉnh sửa.');
    }
    if (dto.status && dto.status !== job.status) {
      if (job.moderationLockedAt) throw new ConflictException('Tin đang bị admin khóa.');
      const allowed = this.canRecruiterTransition(job.status, dto.status);
      if (!allowed) throw new ConflictException('Không thể thực hiện thao tác với trạng thái tin hiện tại.');
      if (dto.status === JobStatus.PUBLISHED) {
        if (revisesContent || !job.moderationApprovedAt || job.moderationLockedAt) {
          throw new ConflictException('Tin cần được admin duyệt trước khi công khai.');
        }
        if ((job.expiryDate && job.expiryDate <= new Date()) || job.hiredCount >= job.targetHires) {
          throw new ConflictException('Hãy kiểm tra hạn đăng và chỉ tiêu trước khi mở lại tin.');
        }
        await this.entitlements.assertCanPublishJob(job.recruiter.userId, id);
        updateData.publishedAt = job.publishedAt ?? new Date();
        updateData.closedAt = null;
        updateData.closeReason = null;
      } else if (dto.status === JobStatus.PENDING_REVIEW) {
        // Draft is free, but a public posting must name a real company.
        const owner = await this.prisma.recruiterProfile.findUnique({
          where: { id: job.recruiterId },
          select: { company: { select: { name: true } } },
        });
        if (!owner?.company?.name?.trim()) {
          throw new BadRequestException(
            'Hãy liên kết tài khoản với doanh nghiệp (Hồ sơ cá nhân → Công ty) trước khi gửi duyệt tin.',
          );
        }
        const skills = dto.skills ?? job.jobSkills;
        if (Number(dto.skillWeight ?? job.skillWeight) > 0 && !skills?.length) {
          throw new BadRequestException('Hãy thêm kỹ năng yêu cầu hoặc đặt trọng số kỹ năng về 0% trước khi gửi duyệt.');
        }
        updateData.moderationSubmittedAt = new Date();
        updateData.moderationSubmittedById = userId;
        updateData.moderationApprovedAt = null;
      } else if (dto.status === JobStatus.CLOSED) {
        updateData.closedAt = new Date();
        updateData.closeReason = JobCloseReason.MANUAL_HR;
      }
      updateData.status = dto.status;
    }
    if (revisesContent && job.moderationApprovedAt) {
      updateData.moderationApprovedAt = null;
      if (!job.moderationLockedAt && (job.status === JobStatus.PUBLISHED || job.status === JobStatus.PAUSED || job.status === JobStatus.CLOSED)) {
        updateData.status = JobStatus.DRAFT;
      }
    }

    // Handle skills update if provided
    if (dto.skills) {
      updateData.jobSkills = {
        deleteMany: {},
        create: dto.skills.map((s) => ({
          skillId: s.skillId,
          requirementType: s.requirementType,
        })),
      };
    }

    // Handle certs update if provided
    if (dto.certificates) {
      updateData.jobCertificates = {
        deleteMany: {},
        create: dto.certificates.map((c) => ({
          certificateName: c.certificateName,
          requirementType: c.requirementType,
        })),
      };
    }

    // Handle languages update if provided
    if (dto.languages) {
      updateData.jobLanguages = {
        deleteMany: {},
        create: dto.languages.map((l) => ({
          language: l.language,
          proficiency: l.proficiency ?? null,
          requirementType: l.requirementType,
        })),
      };
    }

    const updated = await this.updateModeratedJob({
      where: { id, updatedAt: job.updatedAt },
      data: updateData,
      include: {
        department: true,
        category: true,
        jobSkills: {
          include: { skill: true },
        },
        jobCertificates: true,
        jobLanguages: true,
      },
    });

    await this.jobCache?.invalidate();
    return {
      ...updated,
      hiredCount: job.hiredCount,
    };
  }

  async adjustQuota(userId: string, id: string, dto: AdjustJobQuotaDto) {
    const job = await this.findOne(userId, id);
    const hiredCount = job.hiredCount ?? 0;

    const reopenIfClosed = dto.reopenIfClosed ?? true;
    let newStatus = job.status;
    let newClosedAt = job.closedAt;
    let newCloseReason = job.closeReason;

    // If job was closed due to quota reached, and new target > current hired count:
    if (
      reopenIfClosed && job.moderationApprovedAt && !job.moderationLockedAt &&
      job.status === JobStatus.CLOSED &&
      job.closeReason === JobCloseReason.QUOTA_REACHED &&
      dto.targetHires > hiredCount
    ) {
      // Reopen only if job is not expired
      const isExpired = job.expiryDate && new Date(job.expiryDate) <= new Date();
      if (!isExpired) {
        await this.entitlements.assertCanPublishJob(job.recruiter.userId, id);
        newStatus = JobStatus.PUBLISHED;
        newClosedAt = null;
        newCloseReason = null;
      }
    }

    const updated = await this.updateModeratedJob({
      where: { id, updatedAt: job.updatedAt },
      data: {
        targetHires: dto.targetHires,
        status: newStatus,
        closedAt: newClosedAt,
        closeReason: newCloseReason,
      },
      include: {
        department: true,
        category: true,
        jobSkills: {
          include: { skill: true },
        },
        jobCertificates: true,
        jobLanguages: true,
      },
    });

    await this.jobCache?.invalidate();
    return {
      ...updated,
      hiredCount,
      reopened: newStatus === JobStatus.PUBLISHED && job.status === JobStatus.CLOSED,
    };
  }

  async extendExpiry(userId: string, id: string, dto: ExtendJobExpiryDto) {
    const job = await this.findOne(userId, id);

    const newExpiryDate = new Date(dto.expiryDate);
    if (isNaN(newExpiryDate.getTime())) {
      throw new BadRequestException('Định dạng ngày hết hạn không hợp lệ.');
    }
    if (newExpiryDate <= new Date()) {
      throw new BadRequestException('Ngày hết hạn mới phải lớn hơn thời điểm hiện tại.');
    }

    const hiredCount = job.hiredCount ?? 0;
    const reopenIfClosed = dto.reopenIfClosed ?? true;
    let newStatus = job.status;
    let newClosedAt = job.closedAt;
    let newCloseReason = job.closeReason;

    // If job was closed due to expiration, and hired quota not reached:
    if (
      reopenIfClosed && job.moderationApprovedAt && !job.moderationLockedAt &&
      job.status === JobStatus.CLOSED &&
      job.closeReason === JobCloseReason.EXPIRED &&
      hiredCount < job.targetHires
    ) {
      await this.entitlements.assertCanPublishJob(job.recruiter.userId, id);
      newStatus = JobStatus.PUBLISHED;
      newClosedAt = null;
      newCloseReason = null;
    }

    const updated = await this.updateModeratedJob({
      where: { id, updatedAt: job.updatedAt },
      data: {
        expiryDate: newExpiryDate,
        status: newStatus,
        closedAt: newClosedAt,
        closeReason: newCloseReason,
      },
      include: {
        department: true,
        category: true,
        jobSkills: {
          include: { skill: true },
        },
        jobCertificates: true,
        jobLanguages: true,
      },
    });

    await this.jobCache?.invalidate();
    return {
      ...updated,
      hiredCount,
      reopened: newStatus === JobStatus.PUBLISHED && job.status === JobStatus.CLOSED,
    };
  }

  @Cron(CronExpression.EVERY_30_MINUTES)
  async handleAutoExpirePastJobs() {
    const now = new Date();
    const expiredJobs = await this.prisma.jobPosting.findMany({
      where: {
        status: JobStatus.PUBLISHED,
        expiryDate: { lte: now },
      },
      include: {
        recruiter: {
          select: { userId: true },
        },
      },
    });

    if (expiredJobs.length === 0) return;

    this.logger.log(`Found ${expiredJobs.length} expired jobs to auto-close.`);

    for (const job of expiredJobs) {
      await this.prisma.jobPosting.update({
        where: { id: job.id },
        data: {
          status: JobStatus.CLOSED,
          closeReason: JobCloseReason.EXPIRED,
          closedAt: now,
        },
      });
      // Scheduled writes do not pass through the HTTP invalidation interceptor.
      await this.jobCache?.invalidate();

      if (job.recruiter?.userId) {
        try {
          await this.notificationsService.createNotification({
            recipientUserId: job.recruiter.userId,
            title: `Tin tuyển dụng đã hết hạn: ${job.title}`,
            message: `Tin tuyển dụng '${job.title}' (${job.jobCode}) đã quá hạn ngày nộp hồ sơ (${job.expiryDate?.toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}) và đã được tự động đóng. Bạn có thể gia hạn bất kỳ lúc nào để tiếp tục nhận hồ sơ.`,
            payload: { jobId: job.id, type: 'JOB_EXPIRED' },
          });
        } catch (err) {
          this.logger.warn(`Failed to notify recruiter about expired job: ${err}`);
        }
      }
    }
  }

  async remove(userId: string, id: string) {
    const job = await this.findOne(userId, id);
    if (job.status !== JobStatus.DRAFT || job.moderationLockedAt || job.publishedAt || job.applications.length) {
      throw new BadRequestException('Chỉ xóa được bản nháp chưa từng đăng và chưa có hồ sơ ứng tuyển.');
    }

    await this.prisma.jobPosting.delete({
      where: { id, updatedAt: job.updatedAt },
    });

    return { message: 'Job posting deleted successfully' };
  }
}
