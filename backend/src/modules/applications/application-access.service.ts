import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AccountStatus, ApplicationStage, OfferStatus, Prisma, VerificationKind } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

@Injectable()
export class ApplicationAccessService {
  constructor(private readonly prisma: PrismaService) {}

  async recruiterApplicationWhere(
    userId: string,
  ): Promise<Prisma.ApplicationWhereInput> {
    const recruiter = await this.prisma.recruiterProfile.findUnique({
      where: { userId },
      select: { id: true, companyId: true },
    });

    if (!recruiter) {
      throw new NotFoundException('Recruiter profile not found.');
    }

    return recruiter.companyId
      ? { job: { recruiter: { companyId: recruiter.companyId } } }
      : { job: { recruiterId: recruiter.id } };
  }

  async getContractDraftSource(userId: string, applicationId: string) {
    const scope = await this.recruiterApplicationWhere(userId);
    const application = await this.prisma.application.findFirst({
      where: { AND: [scope, { id: applicationId }] },
      select: {
        id: true, currentStage: true,
        candidate: { select: { userId: true, fullName: true, email: true } },
        job: { select: { title: true, recruiter: { select: {
          userId: true, companyId: true, company: { select: { name: true } },
        } } } },
        offer: { select: {
          id: true, status: true, updatedAt: true, salary: true, salaryPeriod: true,
          currency: true, startDate: true, workType: true, workLocation: true, benefits: true,
        } },
      },
    });
    if (!application) {
      throw new NotFoundException('Hồ sơ ứng tuyển không tồn tại hoặc bạn không có quyền truy cập.');
    }

    const { offer } = application;
    if (application.currentStage !== ApplicationStage.OFFERED || offer?.status !== OfferStatus.ACCEPTED) {
      throw new BadRequestException('Hồ sơ phải có thư mời đã chấp nhận và đang chờ ký hợp đồng.');
    }

    return {
      applicationId: application.id,
      jobTitle: application.job.title,
      adminSummary: {
        adminCandidateName: application.candidate.fullName,
        adminCandidateEmail: application.candidate.email,
        adminCompanyName: application.job.recruiter?.company?.name ?? null,
      },
      parties: {
        candidateUserId: application.candidate.userId,
        employerUserId: application.job.recruiter?.userId ?? null,
        companyId: application.job.recruiter?.companyId ?? null,
      },
      offer: {
        id: offer.id, version: offer.updatedAt.toISOString(),
        salary: offer.salary.toString(), salaryPeriod: offer.salaryPeriod, currency: offer.currency,
        startDate: offer.startDate.toISOString(), workType: offer.workType,
        workLocation: offer.workLocation, benefits: offer.benefits,
      },
    };
  }

  async getContractActorAccess(userId: string, applicationId: string, db: Prisma.TransactionClient = this.prisma) {
    const user = await db.user.findUnique({
      where: { id: userId },
      select: {
        status: true,
        userRoles: { select: { role: { select: { code: true } } } },
        recruiterProfile: { select: { companyId: true } },
      },
    });
    if (user?.status !== AccountStatus.ACTIVE) {
      throw new ForbiddenException('Tài khoản không có quyền truy cập hợp đồng.');
    }

    const application = await db.application.findUnique({
      where: { id: applicationId },
      select: {
        candidate: { select: { userId: true } },
        job: { select: { recruiter: { select: { userId: true, companyId: true } } } },
      },
    });
    if (!application) throw new NotFoundException('Hồ sơ ứng tuyển không tồn tại.');

    const employer = application.job.recruiter;
    const companyId = user.recruiterProfile?.companyId;
    const roles = user.userRoles.map(({ role }) => role.code);
    const isEmployerSigner = roles.includes('RECRUITER') && employer?.userId === userId;
    const isRecruiter = isEmployerSigner
      || (roles.includes('RECRUITER') && Boolean(companyId && companyId === employer?.companyId));
    const isCandidate = roles.includes('CANDIDATE') && application.candidate.userId === userId;
    const isAdmin = roles.includes('ADMIN');

    if (!isRecruiter && !isCandidate && !isAdmin) {
      throw new ForbiddenException('Bạn không có quyền truy cập hợp đồng này.');
    }
    return { isRecruiter, isEmployerSigner, isCandidate, isAdmin };
  }

  async getContractVerificationScope(userId: string, kind: VerificationKind) {
    if (kind === VerificationKind.CANDIDATE) {
      const candidate = await this.prisma.candidateProfile.findUnique({ where: { userId }, select: { id: true } });
      if (!candidate) throw new ForbiddenException('Không tìm thấy hồ sơ ứng viên.');
      return `CANDIDATE:${candidate.id}`;
    }
    const recruiter = await this.prisma.recruiterProfile.findUnique({
      where: { userId }, select: { companyId: true },
    });
    if (!recruiter?.companyId) throw new ForbiddenException('Hãy liên kết tài khoản với doanh nghiệp trước.');
    return kind === VerificationKind.COMPANY
      ? `COMPANY:${recruiter.companyId}`
      : `SIGNER:${recruiter.companyId}:${userId}`;
  }

  async candidateProfileId(userId: string): Promise<string> {
    const candidate = await this.prisma.candidateProfile.findUnique({
      where: { userId },
      select: { id: true },
    });

    if (!candidate) {
      throw new NotFoundException('Candidate profile not found.');
    }

    return candidate.id;
  }
}
