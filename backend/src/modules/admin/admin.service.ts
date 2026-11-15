import { BadRequestException, ConflictException, Optional } from '@nestjs/common';
import { EntitlementsService } from '../billing/entitlements.service';
import { JobCacheService } from '../../infrastructure/cache/job-cache.service';
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { JobStatus, AccountStatus, ApplicationStage, Prisma } from '@prisma/client';
import { invalidateUserRoleCache } from '../auth/guards/roles.guard';
import { SupabaseAuthService } from '../auth/supabase-auth.service';

@Injectable()
export class AdminService {
  private readonly logger = new Logger(AdminService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly supabaseAuthService: SupabaseAuthService,
    private readonly entitlements: EntitlementsService,
    @Optional() private readonly jobCache?: JobCacheService,
  ) {}

  async getDashboardStats() {
    this.logger.log('Fetching real-time Admin Dashboard statistics from database...');

    try {
      const [
        totalUsers,
        totalCandidates,
        totalRecruiters,
        totalJobs,
        activeJobs,
        totalSkills,
        totalSkillCategories,
        pendingUnrecognizedSkills,
        totalApplications,
        recentJobs,
        topUnrecognizedSkills,
      ] = await Promise.all([
        this.prisma.user.count(),
        this.prisma.candidateProfile.count(),
        this.prisma.recruiterProfile.count(),
        this.prisma.jobPosting.count(),
        this.prisma.jobPosting.count({
          where: {
            status: JobStatus.PUBLISHED,
          },
        }),
        this.prisma.skill.count(),
        this.prisma.skillCategory.count(),
        this.prisma.unrecognizedSkill.count({
          where: { status: 'PENDING' },
        }),
        this.prisma.application.count(),
        this.prisma.jobPosting.findMany({
          take: 5,
          orderBy: { createdAt: 'desc' },
          include: {
            department: true,
            recruiter: {
              include: {
                company: true,
                user: true,
              },
            },
          },
        }),
        this.prisma.unrecognizedSkill.findMany({
          take: 5,
          where: { status: 'PENDING' },
          orderBy: { frequency: 'desc' },
        }),
      ]);

      return {
        overview: {
          totalUsers,
          totalCandidates,
          totalRecruiters,
          totalJobs,
          activeJobs,
          totalSkills,
          totalSkillCategories,
          pendingUnrecognizedSkills,
          totalApplications,
        },
        recentJobs: recentJobs.map((j) => ({
          id: j.id,
          title: j.title,
          jobCode: j.jobCode,
          department: j.department?.name ?? 'General',
          company: j.recruiter?.company?.name ?? 'SmartRecruit Company',
          status: j.status,
          createdAt: j.createdAt,
        })),
        topUnrecognizedSkills: topUnrecognizedSkills.map((u) => ({
          id: u.id,
          rawSkillName: u.rawSkillName,
          frequency: u.frequency,
          createdAt: u.createdAt,
        })),
      };
    } catch (err: unknown) {
      this.logger.error('Error fetching admin dashboard stats:', err);
      throw err;
    }
  }

  // --- JOB MODERATION FOR ADMIN ---

  async getAdminJobs(status?: string, search?: string) {
    const whereClause: Prisma.JobPostingWhereInput = {};

    if (status && status !== 'ALL') {
      if (!Object.values(JobStatus).includes(status as JobStatus)) {
        throw new BadRequestException('Trạng thái tin không hợp lệ.');
      }
      whereClause.status = status as JobStatus;
    }

    if (search && search.trim()) {
      const q = search.trim();
      whereClause.OR = [
        { title: { contains: q, mode: 'insensitive' } },
        { jobCode: { contains: q, mode: 'insensitive' } },
        { description: { contains: q, mode: 'insensitive' } },
        { recruiter: { company: { name: { contains: q, mode: 'insensitive' } } } },
      ];
    }

    const jobs = await this.prisma.jobPosting.findMany({
      where: whereClause,
      include: {
        department: true,
        recruiter: { select: { company: { select: { name: true } } } },
        moderationSubmittedBy: { select: { fullName: true, email: true } },
        jobSkills: {
          include: {
            skill: true,
          },
        },
      },
      orderBy: status === JobStatus.PENDING_REVIEW ? [{ moderationSubmittedAt: { sort: 'asc', nulls: 'first' } }, { createdAt: 'asc' }] : { createdAt: 'desc' },
      take: 100,
    });

    return jobs.map((j) => ({
      id: j.id,
      jobCode: j.jobCode,
      title: j.title,
      company: j.recruiter.company?.name ?? null,
      department: j.department?.name ?? 'Chưa phân phòng',
      employmentType: j.employmentType,
      experienceLevel: j.experienceLevel,
      workingModel: j.workingModel,
      requiredExperienceYears: j.requiredExperienceYears,
      expiryDate: j.expiryDate,
      submittedAt: j.moderationSubmittedAt,
      submittedBy: j.moderationSubmittedBy,
      status: j.status,
      minSalary: j.minSalary !== null ? Number(j.minSalary) : null,
      maxSalary: j.maxSalary !== null ? Number(j.maxSalary) : null,
      currency: j.currency,
      location: j.location,
      postedDate: j.createdAt,
      description: j.description,
      requirements: j.requirements,
      benefits: j.benefits,
      moderationReason: j.moderationReason,
      moderationLockedAt: j.moderationLockedAt,
      skills: j.jobSkills.map((js) => js.skill.name),
    }));
  }

  async updateJobStatus(id: string, status: JobStatus, reason?: string) {
    const existing = await this.prisma.jobPosting.findUnique({
      where: { id }, include: { recruiter: { select: { userId: true } } },
    });
    if (!existing) throw new NotFoundException('Không tìm thấy bài đăng tuyển dụng.');
    const note = reason?.trim();
    const now = new Date();
    let data: Prisma.JobPostingUpdateInput;
    if (status === JobStatus.PUBLISHED) {
      if (existing.status !== JobStatus.PENDING_REVIEW || existing.moderationLockedAt) {
        throw new ConflictException('Chỉ duyệt tin đang chờ và không bị khóa.');
      }
      const hiredCount = await this.prisma.application.count({
        where: { jobId: id, currentStage: ApplicationStage.HIRED },
      });
      if (hiredCount >= existing.targetHires) {
        throw new ConflictException('Tin đã đủ chỉ tiêu. Recruiter cần điều chỉnh trước khi đăng.');
      }
      if (existing.expiryDate && existing.expiryDate <= now) {
        throw new ConflictException('Tin đã hết hạn. Recruiter cần gia hạn trước khi đăng.');
      }
      await this.entitlements.assertCanPublishJob(existing.recruiter.userId, id);
      data = {
        status, publishedAt: existing.publishedAt ?? now, moderationApprovedAt: existing.moderationApprovedAt ?? now,
        moderationLockedAt: null, moderationReason: null, closedAt: null, closeReason: null,
      };
    } else if (status === JobStatus.CHANGES_REQUESTED) {
      if (existing.status !== JobStatus.PENDING_REVIEW) throw new ConflictException('Tin không còn chờ duyệt.');
      if (!note) throw new BadRequestException('Hãy ghi lý do yêu cầu chỉnh sửa.');
      data = { status, moderationReason: note, moderationApprovedAt: null };
    } else if (status === JobStatus.PAUSED || status === JobStatus.CLOSED) {
      if (!note) throw new BadRequestException('Hãy ghi lý do khóa tin.');
      data = { status, moderationLockedAt: now, moderationReason: note, ...(status === JobStatus.CLOSED ? { closedAt: now } : {}) };
    } else if (status === JobStatus.DRAFT && existing.moderationLockedAt) {
      data = { status, moderationLockedAt: null, moderationApprovedAt: null, moderationReason: null };
    } else {
      throw new ConflictException('Không thể thực hiện thao tác với trạng thái tin hiện tại.');
    }
    const updated = await this.prisma.jobPosting.update({ where: { id, updatedAt: existing.updatedAt }, data })
      .catch((error: unknown) => {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
          throw new ConflictException('Tin vừa thay đổi. Hãy tải lại danh sách rồi thử lại.');
        }
        throw error;
      });
    await this.jobCache?.invalidate();
    return updated;
  }

  async deleteJob(id: string) {
    const existing = await this.prisma.jobPosting.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Không tìm thấy bài đăng tuyển dụng');
    }

    return this.prisma.jobPosting.delete({
      where: { id },
    });
  }

  // --- USER MANAGEMENT FOR ADMIN ---

  async getAdminUsers(role?: string, status?: string, search?: string) {
    const whereClause: any = {};

    if (role && role !== 'ALL') {
      whereClause.userRoles = {
        some: {
          role: {
            code: role,
          },
        },
      };
    }

    if (status && status !== 'ALL') {
      whereClause.status = status as AccountStatus;
    }

    if (search && search.trim()) {
      const q = search.trim();
      whereClause.OR = [
        { email: { contains: q, mode: 'insensitive' } },
        { fullName: { contains: q, mode: 'insensitive' } },
        { phone: { contains: q, mode: 'insensitive' } },
      ];
    }

    const users = await this.prisma.user.findMany({
      where: whereClause,
      include: {
        userRoles: {
          include: {
            role: true,
          },
        },
        candidateProfile: true,
        recruiterProfile: {
          include: {
            company: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    return users.map((u) => {
      const roles = u.userRoles.map((ur) => ur.role.code);
      const companyName = u.recruiterProfile?.company?.name;

      return {
        id: u.id,
        email: u.email,
        fullName: u.fullName,
        phone: u.phone ?? 'N/A',
        status: u.status,
        roles,
        companyName,
        createdAt: u.createdAt,
        lastLoginAt: u.lastLoginAt,
      };
    });
  }

  async updateUserStatus(id: string, status: AccountStatus) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) {
      throw new NotFoundException('Không tìm thấy người dùng');
    }

    const updated = await this.prisma.user.update({
      where: { id },
      data: { status },
    });

    // P0: Instantly clear any cached authentication/role entries for this user
    invalidateUserRoleCache(id);

    return updated;
  }

  async deleteUser(id: string) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) {
      throw new NotFoundException('Không tìm thấy người dùng');
    }

    // P0: Instantly clear role/auth cache
    invalidateUserRoleCache(id);

    // P2 Issue 3: Purge user from Supabase Auth identity provider (auth.users)
    // to prevent ghost logins, stale JWT sessions, or dangling identity credentials.
    try {
      await this.supabaseAuthService.deleteAuthUser(id);
      this.logger.log(`Purged Supabase Auth user identity for: ${id} (${user.email})`);
    } catch (err: any) {
      this.logger.error(`Failed to delete Supabase Auth user for ${id}: ${err.message}`);
    }

    return this.prisma.user.delete({
      where: { id },
    });
  }
}
