import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PackageAudience, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { EntitlementsService } from './entitlements.service';
import { USAGE_FEATURES } from './billing.types';
import { QueryTalentPoolDto } from './dto/query-talent-pool.dto';
import { talentPoolVisibilityWhere } from './talent-pool-visibility';
import { talentPoolRedactor } from './talent-pool-privacy';

@Injectable()
export class TalentPoolService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly entitlements: EntitlementsService,
  ) {}

  async search(userId: string, query: QueryTalentPoolDto) {
    await this.entitlements.assertTalentPool(userId);

    const where: Prisma.CandidateProfileWhereInput = {
      ...talentPoolVisibilityWhere(),
      ...(query.search?.trim()
        ? {
            OR: [
              {
                desiredTitle: {
                  contains: query.search.trim(),
                  mode: 'insensitive',
                },
              },
              {
                professionalSummary: {
                  contains: query.search.trim(),
                  mode: 'insensitive',
                },
              },
            ],
          }
        : {}),
      ...(query.skill
        ? {
            candidateSkills: {
              some: {
                skill: {
                  name: { contains: query.skill, mode: 'insensitive' },
                },
              },
            },
          }
        : {}),
      ...(query.desiredTitle
        ? {
            desiredTitle: {
              contains: query.desiredTitle,
              mode: 'insensitive',
            },
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      this.prisma.candidateProfile.count({ where }),
      this.prisma.candidateProfile.findMany({
        where,
        select: {
          id: true,
          fullName: true,
          desiredTitle: true,
          professionalSummary: true,
          preferredModel: true,
          expectedMinSalary: true,
          expectedMaxSalary: true,
          address: true,
          email: true,
          phone: true,
          linkedinUrl: true,
          githubUrl: true,
          portfolioUrl: true,
          candidateSkills: {
            take: 12,
            select: {
              skill: { select: { id: true, name: true } },
              proficiencyLevel: true,
              isPrimary: true,
            },
          },
          workExperiences: {
            take: 3,
            orderBy: { startDate: 'desc' },
            select: {
              companyName: true,
              positionTitle: true,
              startDate: true,
              endDate: true,
              isCurrent: true,
            },
          },
        },
        orderBy: { updatedAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    const unlocks = await this.prisma.cvUnlock.findMany({
      where: {
        unlockedByUserId: userId,
        candidateProfileId: { in: rows.map((r) => r.id) },
      },
      select: { candidateProfileId: true },
    });
    const unlockedIds = new Set(unlocks.map((u) => u.candidateProfileId));

    return {
      data: rows.map((row) => this.toPublicCard(row, unlockedIds.has(row.id))),
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async getCandidate(userId: string, candidateProfileId: string) {
    await this.entitlements.assertTalentPool(userId);
    return this.getCandidateCard(userId, candidateProfileId, this.prisma);
  }

  private async findUnlockForRecruiterOrCompany(
    userId: string,
    candidateProfileId: string,
    client: Prisma.TransactionClient,
  ) {
    const direct = await client.cvUnlock.findUnique({
      where: {
        unlockedByUserId_candidateProfileId: {
          unlockedByUserId: userId,
          candidateProfileId,
        },
      },
    });
    if (direct) return direct;

    const recruiter = client.recruiterProfile
      ? await client.recruiterProfile.findUnique({
          where: { userId },
          select: { companyId: true },
        })
      : null;
    if (!recruiter?.companyId || !client.cvUnlock.findFirst) return null;

    return client.cvUnlock.findFirst({
      where: {
        candidateProfileId,
        unlockedBy: {
          recruiterProfile: {
            companyId: recruiter.companyId,
          },
        },
      },
    });
  }

  private async getCandidateCard(
    userId: string,
    candidateProfileId: string,
    client: Prisma.TransactionClient,
  ) {
    const unlocked = await this.findUnlockForRecruiterOrCompany(
      userId,
      candidateProfileId,
      client,
    );

    const profile = await client.candidateProfile.findFirst({
      where: unlocked
        ? { id: candidateProfileId }
        : {
            id: candidateProfileId,
            ...talentPoolVisibilityWhere(),
          },
      select: {
        id: true,
        fullName: true,
        desiredTitle: true,
        professionalSummary: true,
        preferredModel: true,
        expectedMinSalary: true,
        expectedMaxSalary: true,
        address: true,
        email: true,
        phone: true,
        linkedinUrl: true,
        githubUrl: true,
        portfolioUrl: true,
        candidateSkills: {
          select: {
            skill: { select: { id: true, name: true } },
            proficiencyLevel: true,
            isPrimary: true,
          },
        },
        workExperiences: {
          orderBy: { startDate: 'desc' },
          select: {
            companyName: true,
            positionTitle: true,
            startDate: true,
            endDate: true,
            isCurrent: true,
            description: true,
          },
        },
        educations: {
          select: {
            schoolName: true,
            major: true,
            degree: true,
            startDate: true,
            endDate: true,
          },
        },
        projects: {
          orderBy: { startDate: 'desc' },
          select: {
            projectName: true,
            projectRole: true,
            description: true,
            technologies: true,
            projectUrl: true,
            startDate: true,
            endDate: true,
          },
        },
        certificates: {
          orderBy: { issueDate: 'desc' },
          select: {
            certificateName: true,
            issuingOrganization: true,
            issueDate: true,
            expiryDate: true,
            credentialUrl: true,
          },
        },
        primaryResume: {
          select: {
            id: true,
            candidateId: true,
            originalFileName: true,
            mimeType: true,
            fileSizeBytes: true,
            parsingStatus: true,
            updatedAt: true,
          },
        },
      },
    });
    if (!profile) {
      throw new NotFoundException(
        'Không tìm thấy hồ sơ công khai trong kho ứng viên.',
      );
    }

    return this.toPublicCard(profile, Boolean(unlocked));
  }

  async unlock(userId: string, candidateProfileId: string) {
    const entitlement = await this.entitlements.assertTalentPool(userId);

    const existing = await this.findUnlockForRecruiterOrCompany(
      userId,
      candidateProfileId,
      this.prisma,
    );
    if (existing) {
      return this.getCandidate(userId, candidateProfileId);
    }

    const profile = await this.prisma.candidateProfile.findFirst({
      where: {
        id: candidateProfileId,
        ...talentPoolVisibilityWhere(),
      },
      select: { id: true },
    });
    if (!profile) {
      throw new NotFoundException(
        'Chỉ mở khóa được hồ sơ đã công khai trong kho ứng viên.',
      );
    }

    if (entitlement.cvUnlockRemaining <= 0) {
      throw new ForbiddenException(
        'Đã hết lượt mở khóa CV trong gói hiện tại. Gia hạn Premium hoặc chờ chu kỳ mới.',
      );
    }
    if (!entitlement.entitlementId) {
      throw new ForbiddenException(
        'Gói Free không hỗ trợ mở khóa CV. Nâng cấp HR Premium.',
      );
    }

    // Quota lives in billing-service, the unlock record in core: no shared
    // transaction, so consume first and compensate (refund) if core fails.
    // Deterministic requestId => concurrent/duplicate clicks are charged once.
    const requestId = `cv-unlock:${userId}:${candidateProfileId}`;
    const consume = await this.entitlements.consumeQuotaAtomically({
      userId,
      audience: PackageAudience.EMPLOYER,
      featureCode: USAGE_FEATURES.CV_UNLOCK,
      requestId,
      quotaField: 'cvUnlockRemaining',
      refType: 'candidate_profile',
      refId: candidateProfileId,
      requireTalentPoolAccess: true,
    });

    try {
      return await this.prisma.$transaction(async (tx) => {
        const stillVisible = await tx.candidateProfile.findFirst({
          where: { id: candidateProfileId, ...talentPoolVisibilityWhere(new Date()) },
          select: { id: true },
        });
        if (!stillVisible)
          throw new NotFoundException('Ứng viên đã ngừng hiển thị hồ sơ.');

        await tx.cvUnlock.create({
          data: {
            entitlementId: consume.usage.entitlementId,
            unlockedByUserId: userId,
            candidateProfileId,
          },
        });

        return this.getCandidateCard(userId, candidateProfileId, tx);
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        // Already unlocked by a concurrent request: the single charge stands.
        return this.getCandidate(userId, candidateProfileId);
      }
      if (!consume.reused) {
        await this.entitlements
          .refundQuotaForRequest({ userId, requestId, quotaField: 'cvUnlockRemaining' })
          .catch(() => undefined);
      }
      throw error;
    }
  }

  private toPublicCard(
    profile: {
      id: string;
      fullName: string;
      desiredTitle: string | null;
      professionalSummary: string | null;
      preferredModel: unknown;
      expectedMinSalary: unknown;
      expectedMaxSalary: unknown;
      address: string | null;
      email: string;
      phone: string | null;
      linkedinUrl: string | null;
      githubUrl: string | null;
      portfolioUrl: string | null;
      candidateSkills?: unknown;
      workExperiences?: unknown;
      educations?: unknown;
      projects?: Array<{ projectUrl: string | null }>;
      certificates?: Array<{ credentialUrl: string | null }>;
      primaryResume?: {
        id: string;
        candidateId: string;
        originalFileName: string;
        mimeType: string;
        fileSizeBytes: number;
        parsingStatus: string;
        updatedAt: Date;
      } | null;
    },
    unlocked: boolean,
  ) {
    const maskedName = this.maskName(profile.fullName);
    const publicValue = unlocked
      ? <T>(value: T) => value
      : talentPoolRedactor(profile);

    return {
      id: profile.id,
      displayName: unlocked ? profile.fullName : publicValue(maskedName),
      desiredTitle: publicValue(profile.desiredTitle),
      professionalSummary: publicValue(profile.professionalSummary),
      preferredModel: profile.preferredModel,
      expectedMinSalary: profile.expectedMinSalary,
      expectedMaxSalary: profile.expectedMaxSalary,
      locationHint: publicValue(this.maskAddress(profile.address)),
      skills: publicValue(profile.candidateSkills ?? []),
      workExperiences: publicValue(profile.workExperiences ?? []),
      educations: publicValue(profile.educations ?? []),
      projects: publicValue(
        (profile.projects ?? []).map((project) => ({
          ...project,
          projectUrl: unlocked ? project.projectUrl : null,
        })),
      ),
      certificates: publicValue(
        (profile.certificates ?? []).map((certificate) => ({
          ...certificate,
          credentialUrl: unlocked ? certificate.credentialUrl : null,
        })),
      ),
      resume:
        unlocked && profile.primaryResume?.candidateId === profile.id
          ? {
              id: profile.primaryResume.id,
              fileName: profile.primaryResume.originalFileName,
              mimeType: profile.primaryResume.mimeType,
              sizeBytes: profile.primaryResume.fileSizeBytes,
              status: profile.primaryResume.parsingStatus,
              updatedAt: profile.primaryResume.updatedAt,
            }
          : null,
      contactUnlocked: unlocked,
      contact: unlocked
        ? {
            email: profile.email,
            phone: profile.phone,
            linkedinUrl: profile.linkedinUrl,
            githubUrl: profile.githubUrl,
            portfolioUrl: profile.portfolioUrl,
            address: profile.address,
          }
        : null,
      privacyNote: unlocked
        ? null
        : 'Thông tin liên hệ bị ẩn cho đến khi bạn mở khóa hồ sơ (Premium).',
    };
  }

  private maskName(fullName: string) {
    const parts = fullName.trim().split(/\s+/);
    if (parts.length === 1) {
      return `${parts[0].slice(0, 1)}***`;
    }
    return `${parts[0]} ${parts[parts.length - 1].slice(0, 1)}.`;
  }

  private maskAddress(address: string | null) {
    if (!address) return null;
    const parts = address
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length <= 1) return '***';
    return parts.slice(-2).join(', ');
  }
}
