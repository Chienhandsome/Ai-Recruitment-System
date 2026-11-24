import { BadRequestException, ConflictException, Optional } from '@nestjs/common';
import { ContractRetentionService } from '../contracts/contract-retention.service';
import { EntitlementsService } from '../billing/entitlements.service';
import { JobCacheService } from '../../infrastructure/cache/job-cache.service';
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { JobStatus, AccountStatus, ApplicationStage, Prisma } from '@prisma/client';
import { invalidateUserRoleCache } from '../auth/guards/roles.guard';
import { SupabaseAuthService } from '../auth/supabase-auth.service';
import { AdminApplicationQueryDto } from './dto/admin-application.dto';
import { AuditLoggerService } from './audit-logger.service';
import { AuditLogQueryDto } from './dto/audit-log-query.dto';
import { NotificationsService } from '../notifications/notifications.service';

@Injectable()
export class AdminService {
  private readonly logger = new Logger(AdminService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly supabaseAuthService: SupabaseAuthService,
    private readonly entitlements: EntitlementsService,
    @Optional() private readonly auditLogger?: AuditLoggerService,
    @Optional() private readonly jobCache?: JobCacheService,
    private readonly contractRetention: ContractRetentionService = new ContractRetentionService(),
    @Optional() private readonly notificationsService?: NotificationsService,
  ) {}

  async getDashboardStats() {
    this.logger.log('Fetching real-time Admin Dashboard statistics from database...');

    try {
      const [
        totalUsers,
        totalCandidates,
        totalRecruiters,
        totalCompanies,
        totalJobs,
        activeJobs,
        totalSkills,
        totalSkillCategories,
        pendingUnrecognizedSkills,
        totalApplications,
        recentJobs,
        topUnrecognizedSkills,
        stageCounts,
      ] = await Promise.all([
        this.prisma.user.count({ where: { deletedAt: null } }),
        this.prisma.candidateProfile.count(),
        this.prisma.recruiterProfile.count(),
        this.prisma.company.count({ where: { deletedAt: null } }),
        this.prisma.jobPosting.count({ where: { deletedAt: null } }),
        this.prisma.jobPosting.count({
          where: {
            status: JobStatus.PUBLISHED,
            deletedAt: null,
          },
        }),
        this.prisma.skill.count(),
        this.prisma.skillCategory.count(),
        this.prisma.unrecognizedSkill.count({
          where: { status: 'PENDING' },
        }),
        this.prisma.application.count({ where: { deletedAt: null } }),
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
        this.prisma.application.groupBy({
          by: ['currentStage'],
          _count: { id: true },
          where: { deletedAt: null },
        }),
      ]);

      return {
        overview: {
          totalUsers,
          totalCandidates,
          totalRecruiters,
          totalCompanies,
          totalJobs,
          activeJobs,
          totalSkills,
          totalSkillCategories,
          pendingUnrecognizedSkills,
          totalApplications,
        },
        stageBreakdown: stageCounts.map((sc) => ({
          stage: sc.currentStage,
          count: sc._count.id,
        })),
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

  async getAdminJobs(status?: string, search?: string, page = 1, limit = 10) {
    const whereClause: Prisma.JobPostingWhereInput = {
      deletedAt: null,
    };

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

    const currentPage = Math.max(1, page);
    const take = Math.min(100, Math.max(1, limit));
    const skip = (currentPage - 1) * take;

    const [total, jobs] = await Promise.all([
      this.prisma.jobPosting.count({ where: whereClause }),
      this.prisma.jobPosting.findMany({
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
        skip,
        take,
      }),
    ]);

    const data = jobs.map((j) => ({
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

    return {
      data,
      meta: {
        total,
        page: currentPage,
        limit: take,
        totalPages: Math.ceil(total / take) || 1,
      },
    };
  }

  async updateJobStatus(
    id: string,
    status: JobStatus,
    reason?: string,
    adminUserId?: string,
  ) {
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
    await this.prisma.auditLog?.create({
      data: {
        userId: adminUserId ?? null,
        action: 'ADMIN_JOB_STATUS_UPDATED',
        entityName: 'JobPosting',
        entityId: id,
        oldValues: { status: existing.status },
        newValues: { status: updated.status, reason: note ?? null },
      },
    });
    return updated;
  }

  async deleteJob(id: string, adminUserId?: string) {
    const deleted = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM job_postings WHERE id = ${id} FOR UPDATE`;
      const existing = await tx.jobPosting.findUnique({ where: { id } });
      if (!existing) throw new NotFoundException('Không tìm thấy bài đăng tuyển dụng');

      const applications = await tx.$queryRaw<Array<{ id: string; currentStage: ApplicationStage }>>`
        SELECT id, current_stage::text AS "currentStage" FROM applications
        WHERE job_id = ${id} ORDER BY id FOR UPDATE
      `;
      if (applications.some(({ currentStage }) => currentStage === ApplicationStage.HIRED)) {
        throw new BadRequestException('Không thể xóa tin tuyển dụng đã có ứng viên trúng tuyển.');
      }
      const applicationIds = applications.map(({ id }) => id);
      await this.contractRetention.confirmApplicationDeletion(tx, applicationIds);

      const disputes = await tx.dispute.findMany({
        where: { applicationId: { in: applicationIds } },
        select: { id: true, disputeNumber: true },
      });
      if (disputes.length > 0) {
        throw new BadRequestException(
          `Không thể xóa bài đăng tuyển dụng do có ${disputes.length} hồ sơ khiếu nại/tranh chấp liên quan. Vui lòng đóng tin thay vì xóa.`,
        );
      }

      if (applicationIds.length) {
        await tx.notification.deleteMany({ where: { applicationId: { in: applicationIds } } });
        // notification-service owns the new notifications: ask it to purge too.
        await this.notificationsService?.purgeByApplicationIds(
          tx,
          applicationIds,
        );
        await tx.application.updateMany({
          where: { id: { in: applicationIds } },
          data: { deletedAt: new Date() },
        });
      }
      const result = await tx.jobPosting.update({
        where: { id },
        data: {
          deletedAt: new Date(),
          status: JobStatus.CLOSED,
        },
      });
      await tx.auditLog.create({
        data: {
          userId: adminUserId ?? null,
          action: 'ADMIN_JOB_DELETED',
          entityName: 'JobPosting',
          entityId: id,
          oldValues: { title: existing.title, jobCode: existing.jobCode, status: existing.status },
        },
      });
      return result;
    });

    await this.jobCache?.invalidate();

    return deleted;
  }

  // --- USER MANAGEMENT FOR ADMIN ---

  async getAdminUsers(role?: string, status?: string, search?: string, page = 1, limit = 10) {
    const whereClause: any = {
      deletedAt: null,
    };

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

    const currentPage = Math.max(1, page);
    const take = Math.min(100, Math.max(1, limit));
    const skip = (currentPage - 1) * take;

    const [total, users] = await Promise.all([
      this.prisma.user.count({ where: whereClause }),
      this.prisma.user.findMany({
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
        skip,
        take,
      }),
    ]);

    const data = users.map((u) => {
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

    return {
      data,
      meta: {
        total,
        page: currentPage,
        limit: take,
        totalPages: Math.ceil(total / take) || 1,
      },
    };
  }

  async updateUserStatus(
    id: string,
    status: AccountStatus,
    adminUserId?: string,
  ) {
    if (adminUserId && adminUserId === id) {
      throw new BadRequestException(
        'Không thể tự khóa hoặc xóa tài khoản Admin của chính mình.',
      );
    }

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

    await this.prisma.auditLog?.create({
      data: {
        userId: adminUserId ?? null,
        action: 'ADMIN_USER_STATUS_UPDATED',
        entityName: 'User',
        entityId: id,
        oldValues: { status: user.status },
        newValues: { status: updated.status },
      },
    });

    return updated;
  }

  async deleteUser(id: string, adminUserId?: string) {
    if (adminUserId && adminUserId === id) {
      throw new BadRequestException(
        'Không thể tự khóa hoặc xóa tài khoản Admin của chính mình.',
      );
    }

    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) {
      throw new NotFoundException('Không tìm thấy người dùng');
    }

    const userDispute = await this.prisma.dispute.findFirst({
      where: { reportedByUserId: id },
    });
    if (userDispute) {
      throw new BadRequestException(
        'Không thể xóa người dùng do có hồ sơ khiếu nại/tranh chấp liên quan. Vui lòng khóa tài khoản thay vì xóa.',
      );
    }

    let deletedUser;
    try {
      deletedUser = await this.prisma.user.update({
        where: { id },
        data: {
          deletedAt: new Date(),
          status: AccountStatus.LOCKED,
        },
      });
    } catch (error: unknown) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2003'
      ) {
        throw new BadRequestException(
          'Không thể xóa người dùng do còn dữ liệu liên quan. Vui lòng khóa tài khoản thay vì xóa.',
        );
      }
      throw error;
    }

    // P0: Instantly clear role/auth cache
    invalidateUserRoleCache(id);

    await this.prisma.auditLog?.create({
      data: {
        userId: adminUserId ?? null,
        action: 'ADMIN_USER_DELETED',
        entityName: 'User',
        entityId: id,
        oldValues: {
          email: user.email,
          fullName: user.fullName,
          status: user.status,
        },
      },
    });

    // P2 Issue 3: Purge user from Supabase Auth identity provider (auth.users)
    // only AFTER Prisma deletion succeeds so Auth is never deleted if Prisma fails.
    try {
      await this.supabaseAuthService.deleteAuthUser(id);
      this.logger.log(`Purged Supabase Auth user identity for: ${id} (${user.email})`);
    } catch (err: any) {
      this.logger.error(`Failed to delete Supabase Auth user for ${id}: ${err.message}`);
    }

    return deletedUser;
  }

  async getAdminBillingOrders(status?: string, search?: string, page = 1, limit = 10) {
    const whereClause: Record<string, any> = {};

    if (status && status !== 'ALL') {
      whereClause.status = status;
    }

    if (search && search.trim()) {
      const q = search.trim();
      whereClause.OR = [
        { user: { email: { contains: q, mode: 'insensitive' } } },
        { user: { fullName: { contains: q, mode: 'insensitive' } } },
        { package: { code: { contains: q, mode: 'insensitive' } } },
        { package: { name: { contains: q, mode: 'insensitive' } } },
      ];
    }

    const currentPage = Math.max(1, page);
    const take = Math.min(100, Math.max(1, limit));
    const skip = (currentPage - 1) * take;

    const [total, orders] = await Promise.all([
      (this.prisma as any).packageOrder.count({ where: whereClause }),
      (this.prisma as any).packageOrder.findMany({
        where: whereClause,
        include: {
          user: {
            select: {
              id: true,
              email: true,
              fullName: true,
              phone: true,
            },
          },
          package: true,
          transactions: {
            select: {
              id: true,
              orderId: true,
              amountVnd: true,
              status: true,
              provider: true,
              providerTxnId: true,
              paidAt: true,
              createdAt: true,
              updatedAt: true,
            },
            orderBy: { createdAt: 'desc' },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
    ]);

    return {
      data: orders,
      meta: {
        total,
        page: currentPage,
        limit: take,
        totalPages: Math.ceil(total / take) || 1,
      },
    };
  }

  async getAdminApplications(query: AdminApplicationQueryDto) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 10));
    const skip = (page - 1) * limit;

    const where: Prisma.ApplicationWhereInput = {
      deletedAt: null,
    };

    if (query.status && query.status !== 'ALL') {
      if (Object.values(ApplicationStage).includes(query.status as ApplicationStage)) {
        where.currentStage = query.status as ApplicationStage;
      }
    }

    if (query.jobId) {
      where.jobId = query.jobId;
    }

    if (query.candidateId) {
      where.candidateId = query.candidateId;
    }

    if (query.search && query.search.trim()) {
      const s = query.search.trim();
      where.OR = [
        { candidate: { user: { fullName: { contains: s, mode: 'insensitive' } } } },
        { candidate: { user: { email: { contains: s, mode: 'insensitive' } } } },
        { job: { title: { contains: s, mode: 'insensitive' } } },
        { job: { jobCode: { contains: s, mode: 'insensitive' } } },
      ];
    }

    const [total, applications] = await this.prisma.$transaction([
      this.prisma.application.count({ where }),
      this.prisma.application.findMany({
        where,
        skip,
        take: limit,
        orderBy: { appliedAt: 'desc' },
        select: {
          id: true,
          jobId: true,
          candidateId: true,
          resumeId: true,
          currentStage: true,
          hrDecision: true,
          hrNotes: true,
          processingStatus: true,
          appliedAt: true,
          updatedAt: true,
          candidate: {
            select: {
              id: true,
              desiredTitle: true,
              user: {
                select: {
                  id: true,
                  fullName: true,
                  email: true,
                  phone: true,
                  avatarUrl: true,
                },
              },
            },
          },
          job: {
            select: {
              id: true,
              jobCode: true,
              title: true,
              employmentType: true,
              location: true,
              recruiter: {
                select: {
                  company: {
                    select: {
                      id: true,
                      name: true,
                      logoUrl: true,
                    },
                  },
                },
              },
            },
          },
          resume: {
            select: {
              id: true,
              originalFileName: true,
              storageBucket: true,
              objectPath: true,
              fileSizeBytes: true,
              mimeType: true,
              parsingStatus: true,
            },
          },
          aiMatchingResults: {
            orderBy: { version: 'desc' },
            take: 1,
            select: {
              id: true,
              overallScore: true,
              matchLevel: true,
              skillScore: true,
              experienceScore: true,
              educationScore: true,
              reasoningSummary: true,
            },
          },
          contract: {
            select: {
              id: true,
              contractNumber: true,
              status: true,
            },
          },
          disputes: {
            select: {
              id: true,
              status: true,
              title: true,
            },
          },
        },
      }),
    ]);

    return {
      data: applications,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  async getAdminApplicationById(id: string) {
    const app = await this.prisma.application.findFirst({
      where: { id, deletedAt: null },
      include: {
        candidate: {
          include: {
            user: {
              select: {
                id: true,
                fullName: true,
                email: true,
                phone: true,
                avatarUrl: true,
                createdAt: true,
              },
            },
          },
        },
        job: {
          include: {
            recruiter: {
              include: {
                company: true,
                user: {
                  select: {
                    fullName: true,
                    email: true,
                  },
                },
              },
            },
          },
        },
        resume: true,
        aiMatchingResults: {
          orderBy: { version: 'desc' },
        },
        statusHistories: {
          orderBy: { createdAt: 'desc' },
        },
        interviews: {
          orderBy: { createdAt: 'desc' },
        },
        contract: true,
        disputes: true,
      },
    });

    if (!app) {
      throw new NotFoundException(`Không tìm thấy đơn ứng tuyển với ID: ${id}`);
    }

    return app;
  }

  async updateUserRoles(id: string, roles: string[], adminUserId?: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      include: { userRoles: { include: { role: true } } },
    });
    if (!user) throw new NotFoundException('Không tìm thấy người dùng');

    const oldRoles = user.userRoles.map((ur) => ur.role.code);

    // Verify requested roles exist
    const dbRoles = await this.prisma.role.findMany({
      where: { code: { in: roles } },
    });
    if (dbRoles.length !== roles.length) {
      throw new BadRequestException('Một hoặc nhiều vai trò không tồn tại trong hệ thống');
    }

    // Replace in transaction
    await this.prisma.$transaction([
      this.prisma.userRole.deleteMany({ where: { userId: id } }),
      this.prisma.userRole.createMany({
        data: dbRoles.map((r) => ({
          userId: id,
          roleId: r.id,
        })),
      }),
    ]);

    // Invalidate role cache
    invalidateUserRoleCache(id);

    // Write audit log
    await this.auditLogger?.log({
      userId: adminUserId,
      action: 'UPDATE_USER_ROLES',
      entityName: 'User',
      entityId: id,
      oldValues: { roles: oldRoles },
      newValues: { roles },
    });

    return {
      success: true,
      userId: id,
      roles,
    };
  }

  async forceLogoutUser(id: string, adminUserId?: string) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('Không tìm thấy người dùng');

    // Invalidate role & token cache
    invalidateUserRoleCache(id);

    await this.auditLogger?.log({
      userId: adminUserId,
      action: 'FORCE_LOGOUT_USER',
      entityName: 'User',
      entityId: id,
      newValues: { forcedAt: new Date().toISOString() },
    });

    return {
      success: true,
      message: `Đã thu hồi phiên và xóa cache vai trò người dùng ${user.fullName} (${user.email})`,
    };
  }

  async getAuditLogs(query: AuditLogQueryDto) {
    if (!this.auditLogger) {
      return { data: [], meta: { total: 0, page: 1, limit: 10, totalPages: 1 } };
    }
    return this.auditLogger.getAuditLogs(query);
  }
}
