import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import {
  NotificationsService,
  type UnreadSummary,
} from '../notifications/notifications.service';
import {
  CandidateProfileStatus,
  SkillSource,
  WorkingModel,
} from '@prisma/client';
import { UpdateCandidateSkillsDto } from './dto/update-candidate-skills.dto';
import { UpdateCandidateProfileDto } from './dto/update-candidate-profile.dto';

/**
 * Resolved candidate profile DTO that merges data from User and CandidateProfile.
 *
 * When a profile is linked to a user account (userId != null), personal info
 * (fullName, email, phone) is sourced from the User table as the single source of truth.
 * Profile-level fields act as overrides only for anonymous/HR-uploaded profiles.
 */
export interface ResolvedCandidateProfile {
  id: string;
  userId: string | null;
  status: CandidateProfileStatus;

  // Personal info — resolved from User when linked, otherwise from profile
  fullName: string;
  email: string;
  phone: string | null;

  // Profile-specific fields
  address: string | null;
  desiredTitle: string | null;
  professionalSummary: string | null;
  linkedinUrl: string | null;
  githubUrl: string | null;
  portfolioUrl: string | null;
  expectedMinSalary: number | null;
  expectedMaxSalary: number | null;
  preferredModel: WorkingModel | null;
  primaryResumeId: string | null;

  createdAt: Date;
  updatedAt: Date;
}

@Injectable()
export class CandidatesService {
  private readonly logger = new Logger(CandidatesService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly notifications?: NotificationsService,
  ) { }

  /**
   * Get a candidate profile by ID with deduplicated personal info.
   * When the profile is linked to a User, fullName/email/phone come from the User table.
   */
  async getResolvedProfile(
    candidateProfileId: string,
  ): Promise<ResolvedCandidateProfile> {
    const profile = await this.prisma.candidateProfile.findUnique({
      where: { id: candidateProfileId },
      include: { user: true },
    });

    if (!profile) {
      throw new NotFoundException(
        `Candidate profile ${candidateProfileId} not found.`,
      );
    }

    return this.resolveProfile(profile);
  }

  /**
   * Get a candidate profile by userId with deduplicated personal info.
   */
  async getResolvedProfileByUserId(
    userId: string,
  ): Promise<ResolvedCandidateProfile> {
    const profile = await this.prisma.candidateProfile.findUnique({
      where: { userId },
      include: { user: true },
    });

    if (!profile) {
      throw new NotFoundException(
        `Candidate profile for user ${userId} not found.`,
      );
    }

    return this.resolveProfile(profile);
  }

  /**
   * Update the profile status (EMPTY → PROCESSING → READY / FAILED).
   */
  async updateProfileStatus(
    candidateProfileId: string,
    status: CandidateProfileStatus,
  ): Promise<void> {
    await this.prisma.candidateProfile.update({
      where: { id: candidateProfileId },
      data: { status },
    });

    this.logger.log(
      `CandidateProfile ${candidateProfileId} status updated to ${status}`,
    );
  }

  /**
   * Set the primary resume for a candidate profile.
   * Validates that the resume belongs to the candidate.
   */
  async setPrimaryResume(
    candidateProfileId: string,
    resumeId: string,
  ): Promise<void> {
    let resolvedCandidateId = candidateProfileId;
    let resume = await this.prisma.resume.findFirst({
      where: { id: resumeId, candidateId: resolvedCandidateId },
    });

    if (!resume && this.prisma.candidateProfile?.findUnique) {
      const profileByUser = await this.prisma.candidateProfile.findUnique({
        where: { userId: candidateProfileId },
        select: { id: true },
      });
      if (profileByUser) {
        resolvedCandidateId = profileByUser.id;
        resume = await this.prisma.resume.findFirst({
          where: { id: resumeId, candidateId: resolvedCandidateId },
        });
      }
    }

    if (!resume) {
      throw new NotFoundException(
        `Resume ${resumeId} not found or does not belong to candidate ${resolvedCandidateId}.`,
      );
    }

    await this.prisma.candidateProfile.update({
      where: { id: resolvedCandidateId },
      data: { primaryResumeId: resumeId },
    });

    this.logger.log(
      `CandidateProfile ${resolvedCandidateId} primary resume set to ${resumeId}`,
    );
  }

  // ─── Profile Update ─────────────────────────────────────────────────

  /**
   * Update candidate profile info and optionally the linked User's name/phone.
   */
  async updateProfile(userId: string, dto: UpdateCandidateProfileDto) {
    if (dto.isProfilePublic === true) {
      throw new BadRequestException('Vui lòng bật tìm việc trong mục Tìm việc chủ động để xác nhận quyền lợi gói và đồng ý chia sẻ hồ sơ.');
    }
    const profile = await this.prisma.candidateProfile.findUnique({
      where: { userId },
    });

    if (!profile) {
      throw new NotFoundException(
        `Candidate profile for user ${userId} not found.`,
      );
    }

    // Update candidate profile fields
    const profileData: Record<string, unknown> = {};
    if (dto.fullName) profileData.fullName = dto.fullName;
    if (dto.phone !== undefined) profileData.phone = dto.phone || null;
    if (dto.address !== undefined) profileData.address = dto.address || null;
    if (dto.desiredTitle !== undefined)
      profileData.desiredTitle = dto.desiredTitle || null;
    if (dto.professionalSummary !== undefined)
      profileData.professionalSummary = dto.professionalSummary || null;
    if (dto.linkedinUrl !== undefined)
      profileData.linkedinUrl = dto.linkedinUrl || null;
    if (dto.githubUrl !== undefined)
      profileData.githubUrl = dto.githubUrl || null;
    if (dto.portfolioUrl !== undefined)
      profileData.portfolioUrl = dto.portfolioUrl || null;
    if (dto.expectedMinSalary !== undefined)
      profileData.expectedMinSalary = dto.expectedMinSalary ?? null;
    if (dto.expectedMaxSalary !== undefined)
      profileData.expectedMaxSalary = dto.expectedMaxSalary ?? null;
    if (dto.preferredModel !== undefined)
      profileData.preferredModel = dto.preferredModel ?? null;

    const clearsRequiredField = [dto.desiredTitle, dto.professionalSummary].some(
      (value) => value !== undefined && !value?.trim(),
    );
    if (dto.isProfilePublic === false || clearsRequiredField) {
      profileData.isProfilePublic = false;
      profileData.jobSeekingEnabled = false;
      profileData.jobSeekingUntil = null;
      profileData.jobSeekingEntitlementId = null;
    }

    if (
      dto.expectedMinSalary !== undefined &&
      dto.expectedMinSalary !== null &&
      dto.expectedMaxSalary !== undefined &&
      dto.expectedMaxSalary !== null &&
      dto.expectedMinSalary > dto.expectedMaxSalary
    ) {
      throw new BadRequestException(
        'Mức lương kỳ vọng tối thiểu không thể lớn hơn mức lương tối đa.',
      );
    }

    if (Array.isArray(dto.workExperiences)) {
      for (const exp of dto.workExperiences) {
        if (!exp.isCurrent && exp.startDate && exp.endDate) {
          if (new Date(exp.startDate) > new Date(exp.endDate)) {
            throw new BadRequestException(
              `Kinh nghiệm làm việc tại "${exp.companyName || ''}": Ngày bắt đầu không thể sau ngày kết thúc.`,
            );
          }
        }
      }
    }

    if (Array.isArray(dto.educations)) {
      for (const edu of dto.educations) {
        if (edu.startDate && edu.endDate) {
          if (new Date(edu.startDate) > new Date(edu.endDate)) {
            throw new BadRequestException(
              `Học vấn tại "${edu.schoolName || ''}": Ngày bắt đầu không thể sau ngày kết thúc.`,
            );
          }
        }
      }
    }

    if (Array.isArray(dto.projects)) {
      for (const proj of dto.projects) {
        if (proj.startDate && proj.endDate) {
          if (new Date(proj.startDate) > new Date(proj.endDate)) {
            throw new BadRequestException(
              `Dự án "${proj.projectName || ''}": Ngày bắt đầu không thể sau ngày kết thúc.`,
            );
          }
        }
      }
    }

    if (Array.isArray(dto.certificates)) {
      for (const cert of dto.certificates) {
        if (cert.issueDate && cert.expiryDate) {
          if (new Date(cert.issueDate) > new Date(cert.expiryDate)) {
            throw new BadRequestException(
              `Chứng chỉ "${cert.certificateName || ''}": Ngày cấp không thể sau ngày hết hạn.`,
            );
          }
        }
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      // 0. Update user-level fields (fullName, phone) atomically on User table
      if (dto.fullName || dto.phone !== undefined) {
        const userData: Record<string, unknown> = {};
        if (dto.fullName) userData.fullName = dto.fullName;
        if (dto.phone !== undefined) userData.phone = dto.phone || null;

        await tx.user.update({
          where: { id: userId },
          data: userData,
        });
      }

      // 1. Update Profile scalars
      const p = await tx.candidateProfile.update({
        where: { id: profile.id },
        data: profileData,
      });

      // 2. Update Work Experiences if provided
      if (Array.isArray(dto.workExperiences)) {
        const requestedExtractedIds = dto.workExperiences
          .filter((item) => item.source === 'EXTRACTED' && item.id)
          .map((item) => item.id!);
        const preservedExtractedIds = new Set(
          (
            await tx.workExperience.findMany({
              where: {
                candidateProfileId: profile.id,
                source: 'EXTRACTED',
                id: { in: requestedExtractedIds },
              },
              select: { id: true },
            })
          ).map((item) => item.id),
        );
        await tx.workExperience.deleteMany({
          where: {
            candidateProfileId: profile.id,
            OR: [
              { source: 'MANUAL' },
              {
                source: 'EXTRACTED',
                ...(preservedExtractedIds.size > 0
                  ? { id: { notIn: [...preservedExtractedIds] } }
                  : {}),
              },
            ],
          },
        });
        const manualExperiences = dto.workExperiences.filter(
          (item) => !item.id || !preservedExtractedIds.has(item.id),
        );
        if (manualExperiences.length > 0) {
          await tx.workExperience.createMany({
            data: manualExperiences.map((exp) => ({
              candidateProfileId: profile.id,
              source: 'MANUAL',
              resumeId: null,
              companyName: exp.companyName,
              positionTitle: exp.positionTitle,
              startDate: exp.startDate ? new Date(exp.startDate) : new Date(),
              endDate: exp.endDate ? new Date(exp.endDate) : null,
              isCurrent: exp.isCurrent ?? false,
              description: exp.description || null,
              achievements: exp.achievements || null,
            })),
          });
        }
      }

      // 3. Update Educations if provided
      if (Array.isArray(dto.educations)) {
        const requestedExtractedIds = dto.educations
          .filter((item) => item.source === 'EXTRACTED' && item.id)
          .map((item) => item.id!);
        const preservedExtractedIds = new Set(
          (
            await tx.education.findMany({
              where: {
                candidateProfileId: profile.id,
                source: 'EXTRACTED',
                id: { in: requestedExtractedIds },
              },
              select: { id: true },
            })
          ).map((item) => item.id),
        );
        await tx.education.deleteMany({
          where: {
            candidateProfileId: profile.id,
            OR: [
              { source: 'MANUAL' },
              {
                source: 'EXTRACTED',
                ...(preservedExtractedIds.size > 0
                  ? { id: { notIn: [...preservedExtractedIds] } }
                  : {}),
              },
            ],
          },
        });
        const manualEducations = dto.educations.filter(
          (item) => !item.id || !preservedExtractedIds.has(item.id),
        );
        if (manualEducations.length > 0) {
          await tx.education.createMany({
            data: manualEducations.map((edu) => ({
              candidateProfileId: profile.id,
              source: 'MANUAL',
              resumeId: null,
              schoolName: edu.schoolName,
              major: edu.major || null,
              degree: edu.degree || null,
              startDate: edu.startDate ? new Date(edu.startDate) : null,
              endDate: edu.endDate ? new Date(edu.endDate) : null,
              description: edu.description || null,
              gpa: edu.gpa !== undefined && edu.gpa !== null ? Number(edu.gpa) : null,
              gpaScale: edu.gpaScale !== undefined && edu.gpaScale !== null ? Number(edu.gpaScale) : null,
              academicHonors: edu.academicHonors || null,
            })),
          });
        }
      }

      // 4. Update Projects if provided
      if (Array.isArray(dto.projects)) {
        const requestedExtractedIds = dto.projects
          .filter((item) => item.source === 'EXTRACTED' && item.id)
          .map((item) => item.id!);
        const preservedExtractedIds = new Set(
          (
            await tx.project.findMany({
              where: {
                candidateProfileId: profile.id,
                source: 'EXTRACTED',
                id: { in: requestedExtractedIds },
              },
              select: { id: true },
            })
          ).map((item) => item.id),
        );
        await tx.project.deleteMany({
          where: {
            candidateProfileId: profile.id,
            OR: [
              { source: 'MANUAL' },
              {
                source: 'EXTRACTED',
                ...(preservedExtractedIds.size > 0
                  ? { id: { notIn: [...preservedExtractedIds] } }
                  : {}),
              },
            ],
          },
        });
        const manualProjects = dto.projects.filter(
          (item) => !item.id || !preservedExtractedIds.has(item.id),
        );
        if (manualProjects.length > 0) {
          await tx.project.createMany({
            data: manualProjects.map((proj) => {
              let techs: string[] | null = null;
              if (Array.isArray(proj.technologies)) {
                techs = proj.technologies;
              } else if (typeof proj.technologies === 'string') {
                techs = proj.technologies
                  .split(',')
                  .map((t) => t.trim())
                  .filter(Boolean);
              }

              return {
                candidateProfileId: profile.id,
                source: 'MANUAL' as const,
                resumeId: null,
                projectName: proj.projectName,
                projectRole: proj.projectRole || null,
                description: proj.description || null,
                technologies: techs ?? undefined,
                projectUrl: proj.projectUrl || null,
                startDate: proj.startDate ? new Date(proj.startDate) : null,
                endDate: proj.endDate ? new Date(proj.endDate) : null,
              };
            }),
          });
        }
      }

      // 5. Update Certificates if provided
      if (Array.isArray(dto.certificates)) {
        const requestedExtractedIds = dto.certificates
          .filter((item) => item.source === 'EXTRACTED' && item.id)
          .map((item) => item.id!);
        const preservedExtractedIds = new Set(
          (
            await tx.certificate.findMany({
              where: {
                candidateProfileId: profile.id,
                source: 'EXTRACTED',
                id: { in: requestedExtractedIds },
              },
              select: { id: true },
            })
          ).map((item) => item.id),
        );
        await tx.certificate.deleteMany({
          where: {
            candidateProfileId: profile.id,
            OR: [
              { source: 'MANUAL' },
              {
                source: 'EXTRACTED',
                ...(preservedExtractedIds.size > 0
                  ? { id: { notIn: [...preservedExtractedIds] } }
                  : {}),
              },
            ],
          },
        });
        const manualCertificates = dto.certificates.filter(
          (item) => !item.id || !preservedExtractedIds.has(item.id),
        );
        if (manualCertificates.length > 0) {
          await tx.certificate.createMany({
            data: manualCertificates.map((cert) => ({
              candidateProfileId: profile.id,
              source: 'MANUAL',
              resumeId: null,
              certificateName: cert.certificateName,
              issuingOrganization: cert.issuingOrganization || 'Unknown',
              issueDate: cert.issueDate ? new Date(cert.issueDate) : null,
              expiryDate: cert.expiryDate ? new Date(cert.expiryDate) : null,
              credentialUrl: cert.credentialUrl ?? null,
            })),
          });
        }
      }

      return p;
    });

    this.logger.log(`CandidateProfile ${profile.id} updated by user ${userId}`);
    return updated;
  }

  // ─── Candidate Skills ────────────────────────────────────────────────

  /**
   * Get all skills for a candidate, including skill details and category.
   */
  async getCandidateSkills(candidateProfileId: string) {
    return this.prisma.candidateSkill.findMany({
      where: { candidateId: candidateProfileId },
      include: {
        skill: {
          include: { category: true },
        },
      },
      orderBy: [{ isPrimary: 'desc' }, { createdAt: 'desc' }],
    });
  }

  /**
   * Save the candidate's effective skill list.
   *
   * Unchanged EXTRACTED rows keep their CV evidence. Once the candidate edits
   * an extracted skill, that row becomes SELF_DECLARED so future CV hydration
   * cannot overwrite the user's correction. VERIFIED rows are always protected.
   */
  async updateCandidateSkills(
    candidateProfileId: string,
    dto: UpdateCandidateSkillsDto,
  ) {
    // Verify candidate exists
    const profile = await this.prisma.candidateProfile.findUnique({
      where: { id: candidateProfileId },
    });

    if (!profile) {
      throw new NotFoundException(
        `Candidate profile ${candidateProfileId} not found.`,
      );
    }

    const submittedSkills = [
      ...new Map(dto.skills.map((skill) => [skill.skillId, skill])).values(),
    ];
    const submittedSkillIds = submittedSkills.map((skill) => skill.skillId);

    await this.prisma.$transaction(async (tx) => {
      const existingSkills = await tx.candidateSkill.findMany({
        where: { candidateId: candidateProfileId },
        select: {
          skillId: true,
          proficiencyLevel: true,
          isPrimary: true,
          source: true,
        },
      });
      const existingBySkillId = new Map(
        existingSkills.map((skill) => [skill.skillId, skill]),
      );

      // Missing editable rows were removed from the unified editor. VERIFIED
      // rows remain even if a stale or malicious client omits them.
      await tx.candidateSkill.deleteMany({
        where: {
          candidateId: candidateProfileId,
          source: {
            in: [SkillSource.EXTRACTED, SkillSource.SELF_DECLARED],
          },
          skillId: { notIn: submittedSkillIds },
        },
      });

      for (const skillItem of submittedSkills) {
        const existing = existingBySkillId.get(skillItem.skillId);
        const isPrimary = skillItem.isPrimary ?? false;

        if (existing?.source === SkillSource.VERIFIED) continue;

        const unchangedExtractedSkill =
          existing?.source === SkillSource.EXTRACTED &&
          existing.proficiencyLevel === skillItem.proficiencyLevel &&
          existing.isPrimary === isPrimary;
        if (unchangedExtractedSkill) continue;

        await tx.candidateSkill.upsert({
          where: {
            candidateId_skillId: {
              candidateId: candidateProfileId,
              skillId: skillItem.skillId,
            },
          },
          update: {
            proficiencyLevel: skillItem.proficiencyLevel,
            isPrimary,
            source: SkillSource.SELF_DECLARED,
            resumeId: null,
            isInferred: false,
            sourceText: null,
          },
          create: {
            candidateId: candidateProfileId,
            skillId: skillItem.skillId,
            proficiencyLevel: skillItem.proficiencyLevel,
            isPrimary,
            source: SkillSource.SELF_DECLARED,
          },
        });
      }
    });

    this.logger.log(
      `CandidateProfile ${candidateProfileId}: saved ${submittedSkills.length} skills`,
    );

    return this.getCandidateSkills(candidateProfileId);
  }

  /**
   * Remove a single skill from a candidate's profile.
   * Candidate-owned and AI-extracted skills can be removed. VERIFIED skills
   * are protected because their provenance is managed outside this editor.
   */
  async removeCandidateSkill(
    candidateProfileId: string,
    skillId: string,
  ): Promise<void> {
    const existing = await this.prisma.candidateSkill.findUnique({
      where: {
        candidateId_skillId: {
          candidateId: candidateProfileId,
          skillId,
        },
      },
    });

    if (!existing) {
      throw new NotFoundException(
        `Skill ${skillId} not found on candidate profile ${candidateProfileId}.`,
      );
    }

    if (existing.source === SkillSource.VERIFIED) {
      throw new ForbiddenException(
        'Verified skills cannot be removed by the candidate.',
      );
    }

    await this.prisma.candidateSkill.delete({
      where: {
        candidateId_skillId: {
          candidateId: candidateProfileId,
          skillId,
        },
      },
    });

    this.logger.log(
      `CandidateProfile ${candidateProfileId}: removed skill ${skillId}`,
    );
  }

  // ─── Private Helpers ────────────────────────────────────────────────

  /**
   * Resolve personal info from User table when available, falling back to profile fields.
   * This implements the service-layer deduplication: User is the source of truth for
   * registered candidates, while profile fields serve anonymous/HR-uploaded candidates.
   */
  private resolveProfile(profile: {
    id: string;
    userId: string | null;
    status: CandidateProfileStatus;
    fullName: string;
    email: string;
    phone: string | null;
    address: string | null;
    desiredTitle: string | null;
    professionalSummary: string | null;
    linkedinUrl: string | null;
    githubUrl: string | null;
    portfolioUrl: string | null;
    expectedMinSalary?: unknown;
    expectedMaxSalary?: unknown;
    preferredModel?: WorkingModel | null;
    primaryResumeId: string | null;
    createdAt: Date;
    updatedAt: Date;
    user: {
      fullName: string;
      email: string;
      phone: string | null;
    } | null;
  }): ResolvedCandidateProfile {
    const hasLinkedUser = profile.user !== null;

    return {
      id: profile.id,
      userId: profile.userId,
      status: profile.status,

      // Deduplication: prefer User data when linked
      fullName: hasLinkedUser ? profile.user!.fullName : profile.fullName,
      email: hasLinkedUser ? profile.user!.email : profile.email,
      phone: hasLinkedUser ? profile.user!.phone : profile.phone,

      // Profile-specific fields (no dedup needed)
      address: profile.address,
      desiredTitle: profile.desiredTitle,
      professionalSummary: profile.professionalSummary,
      linkedinUrl: profile.linkedinUrl,
      githubUrl: profile.githubUrl,
      portfolioUrl: profile.portfolioUrl,
      expectedMinSalary: profile.expectedMinSalary
        ? Number(profile.expectedMinSalary)
        : null,
      expectedMaxSalary: profile.expectedMaxSalary
        ? Number(profile.expectedMaxSalary)
        : null,
      preferredModel: profile.preferredModel ?? null,
      primaryResumeId: profile.primaryResumeId,

      createdAt: profile.createdAt,
      updatedAt: profile.updatedAt,
    };
  }

  async getDashboard(userId: string) {
    const profile = await this.prisma.candidateProfile.findUnique({
      where: { userId },
      include: {
        user: {
          select: {
            fullName: true,
            email: true,
            phone: true,
            avatarUrl: true,
          },
        },
        workExperiences: true,
        educations: true,
        candidateSkills: true,
      },
    });

    if (!profile) {
      throw new NotFoundException(
        `Candidate profile for user ${userId} not found.`,
      );
    }

    const now = new Date();

    const emptyUnread: UnreadSummary = {
      unreadCount: 0,
      applicationIdsWithUnread: new Set(),
    };
    const [applications, pendingInvitationsCount, unreadSummary] =
      await Promise.all([
        this.prisma.application.findMany({
          where: { candidateId: profile.id },
          include: {
            job: {
              select: {
                id: true,
                title: true,
                location: true,
                recruiter: {
                  select: {
                    company: {
                      select: { id: true, name: true, logoUrl: true },
                    },
                  },
                },
              },
            },
            interviews: {
              where: {
                status: { in: ['SCHEDULED', 'IN_PROGRESS'] },
                scheduledAt: { gte: now },
              },
              orderBy: { scheduledAt: 'asc' },
              select: {
                id: true,
                title: true,
                type: true,
                status: true,
                scheduledAt: true,
                durationMinutes: true,
                locationOrLink: true,
                candidateResponse: true,
              },
            },
            offer: true,
          },
          orderBy: { appliedAt: 'desc' },
        }),
        this.prisma.talentInvitation.count({
          where: {
            candidateId: profile.id,
            status: 'PENDING',
            expiresAt: { gte: now },
          },
        }),
        // Notifications live in notification-service (own database).
        this.notifications?.getUnreadSummary(userId) ?? emptyUnread,
      ]);
    const unreadNotificationsCount = unreadSummary.unreadCount;

    const stageCounts: Record<string, number> = {
      RECEIVED: 0,
      SCREENING: 0,
      SHORTLISTED: 0,
      INTERVIEW_SCHEDULED: 0,
      INTERVIEWED: 0,
      OFFERED: 0,
      HIRED: 0,
      REJECTED: 0,
      WITHDRAWN: 0,
    };

    let activeApplicationsCount = 0;
    const upcomingInterviews: Array<{
      id: string;
      applicationId: string;
      jobTitle: string;
      companyName: string;
      title: string;
      type: string;
      status: string;
      scheduledAt: string;
      durationMinutes: number;
      locationOrLink: string | null;
      candidateResponse: string | null;
    }> = [];

    const activeOffers: Array<{
      id: string;
      applicationId: string;
      jobTitle: string;
      companyName: string;
      salary: number;
      currency: string;
      salaryPeriod: string;
      status: string;
      benefits: string | null;
    }> = [];

    let expiredOffersCount = 0;
    let pendingOffersCount = 0;
    let acceptedOffersAwaitingContractCount = 0;

    for (const app of applications) {
      // Offer "actionable": đơn đang OFFERED, offer còn PENDING và chưa quá hạn.
      // Thẻ "Đề nghị nhận việc" và cột tiến trình dùng chung tiêu chí này.
      const isOfferedStage = app.currentStage === 'OFFERED';
      // Ba nhóm offer của đơn đang ở giai đoạn OFFERED:
      //  - PENDING còn hạn          -> chờ phản hồi (vào thẻ + cột)
      //  - ACCEPTED (chờ ký HĐ)     -> đã đồng ý, chờ ký (vào thẻ + cột)
      //  - còn lại (PENDING quá hạn, EXPIRED...) -> hết hạn, đếm riêng
      const isPendingOffer =
        isOfferedStage &&
        app.offer?.status === 'PENDING' &&
        (!app.offer.expiresAt || new Date(app.offer.expiresAt) > now);
      const isAcceptedAwaitingContract =
        isOfferedStage && app.offer?.status === 'ACCEPTED';

      if (isPendingOffer) {
        pendingOffersCount++;
        stageCounts.OFFERED++;
      } else if (isAcceptedAwaitingContract) {
        acceptedOffersAwaitingContractCount++;
        stageCounts.OFFERED++;
      } else if (isOfferedStage) {
        // Giữ nguyên stage; chỉ đếm riêng để hiển thị ghi chú.
        expiredOffersCount++;
      } else if (stageCounts[app.currentStage] !== undefined) {
        stageCounts[app.currentStage]++;
      }
      if (!['REJECTED', 'WITHDRAWN', 'HIRED'].includes(app.currentStage)) {
        activeApplicationsCount++;
      }

      if (app.interviews && app.interviews.length > 0) {
        for (const interview of app.interviews) {
          upcomingInterviews.push({
            id: interview.id,
            applicationId: app.id,
            jobTitle: app.job?.title || 'Chưa xác định',
            companyName:
              app.job?.recruiter?.company?.name || 'Doanh nghiệp ẩn danh',
            title: interview.title || 'Phỏng vấn',
            type: interview.type,
            status: interview.status,
            scheduledAt: interview.scheduledAt
              ? interview.scheduledAt.toISOString()
              : now.toISOString(),
            durationMinutes: interview.durationMinutes ?? 45,
            locationOrLink: interview.locationOrLink,
            candidateResponse: interview.candidateResponse,
          });
        }
      }

      if (
        app.offer &&
        app.offer.status === 'PENDING' &&
        (!app.offer.expiresAt || new Date(app.offer.expiresAt) > now)
      ) {
        activeOffers.push({
          id: app.offer.id,
          applicationId: app.id,
          jobTitle: app.job?.title || 'Chưa xác định',
          companyName:
            app.job?.recruiter?.company?.name || 'Doanh nghiệp ẩn danh',
          salary: Number(app.offer.salary || 0),
          currency: app.offer.currency || 'VND',
          salaryPeriod: app.offer.salaryPeriod || 'MONTHLY',
          status: app.offer.status,
          benefits: app.offer.benefits,
        });
      }
    }

    upcomingInterviews.sort(
      (a, b) =>
        new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime(),
    );

    // Profile completeness calculation
    let completenessScore = 0;
    const tips: string[] = [];

    const hasName = !!(profile.fullName || profile.user?.fullName);
    const hasContact = !!(profile.phone || profile.user?.phone);
    const hasTitle = !!profile.desiredTitle;
    const hasSummary = !!profile.professionalSummary;
    const hasResume = !!profile.primaryResumeId;
    const hasWorkExp = profile.workExperiences.length > 0;
    const hasEducation = profile.educations.length > 0;
    const hasSkills = profile.candidateSkills.length >= 3;

    if (hasName) completenessScore += 10;
    if (hasContact) completenessScore += 10;
    else tips.push('Cập nhật số điện thoại liên hệ để nhà tuyển dụng dễ dàng kết nối');

    if (hasTitle) completenessScore += 10;
    else tips.push('Thêm chức danh mong muốn (VD: Senior Backend Engineer)');

    if (hasSummary) completenessScore += 10;
    else tips.push('Thêm tóm tắt giới thiệu bản thân để thu hút nhà tuyển dụng');

    if (hasResume) completenessScore += 20;
    else tips.push('Tải lên CV (PDF/DOCX) để mở khóa AI Matching và ứng tuyển nhanh');

    if (hasWorkExp) completenessScore += 15;
    else tips.push('Bổ sung ít nhất 1 kinh nghiệm làm việc thực tế');

    if (hasEducation) completenessScore += 10;
    else tips.push('Bổ sung thông tin học vấn và trường đào tạo');

    if (hasSkills) completenessScore += 15;
    else tips.push('Thêm ít nhất 3 kỹ năng chuyên môn cốt lõi');

    const recentApplications = applications.slice(0, 5).map((app) => ({
      id: app.id,
      jobId: app.job?.id || '',
      jobTitle: app.job?.title || 'Chưa xác định',
      companyName:
        app.job?.recruiter?.company?.name || 'Doanh nghiệp ẩn danh',
      companyLogo: app.job?.recruiter?.company?.logoUrl || null,
      location: app.job?.location || 'Toàn quốc',
      currentStage: app.currentStage,
      processingStatus: app.processingStatus,
      appliedAt: app.appliedAt.toISOString(),
      hasUnreadUpdate: unreadSummary.applicationIdsWithUnread.has(app.id),
    }));

    return {
      candidate: {
        id: profile.id,
        fullName: profile.fullName || profile.user?.fullName || 'Ứng viên',
        email: profile.email || profile.user?.email || '',
        avatarUrl: profile.user?.avatarUrl || null,
        desiredTitle: profile.desiredTitle,
        reliabilityScore: profile.reliabilityScore,
        isProfilePublic: profile.isProfilePublic,
        jobSeekingEnabled: profile.jobSeekingEnabled,
        primaryResumeId: profile.primaryResumeId,
      },
      summary: {
        totalApplications: applications.length,
        activeApplications: activeApplicationsCount,
        interviewsCount: upcomingInterviews.length,
        offersCount: pendingOffersCount + acceptedOffersAwaitingContractCount,
        pendingOffersCount,
        acceptedOffersAwaitingContractCount,
        unreadNotificationsCount,
        pendingInvitationsCount,
        stageCounts,
        expiredOffersCount,
      },
      upcomingInterviews,
      activeOffers,
      recentApplications,
      profileCompleteness: {
        score: completenessScore,
        hasAvatar: !!profile.user?.avatarUrl,
        hasResume,
        hasTitle,
        hasSummary,
        hasPhone: hasContact,
        hasWorkExperience: hasWorkExp,
        hasEducation,
        hasSkills,
        tips,
      },
    };
  }
}
