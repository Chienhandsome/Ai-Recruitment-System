import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import {
  AdminCompanyQueryDto,
  VerifyCompanyDto,
  UpdateCompanyStatusDto,
  VerifyAction,
} from './dto/company.dto';
import { CompanyVerificationStatus, Prisma } from '@prisma/client';
import { PaginatedResult } from '../../common/dto/pagination.dto';
import type { AuthenticatedUser } from '../auth/auth.types';

@Injectable()
export class CompaniesService {
  constructor(private readonly prisma: PrismaService) {}

  async getAdminCompanies(
    query: AdminCompanyQueryDto,
  ): Promise<PaginatedResult<any>> {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 10));
    const skip = (page - 1) * limit;

    const where: Prisma.CompanyWhereInput = {
      deletedAt: null,
    };

    if (query.status && query.status !== 'ALL') {
      if (Object.values(CompanyVerificationStatus).includes(query.status as CompanyVerificationStatus)) {
        where.status = query.status as CompanyVerificationStatus;
      }
    }

    if (query.search && query.search.trim()) {
      const s = query.search.trim();
      where.OR = [
        { name: { contains: s, mode: 'insensitive' } },
        { taxCode: { contains: s, mode: 'insensitive' } },
        { code: { contains: s, mode: 'insensitive' } },
        { address: { contains: s, mode: 'insensitive' } },
      ];
    }

    const [total, companies] = await this.prisma.$transaction([
      this.prisma.company.count({ where }),
      this.prisma.company.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          name: true,
          code: true,
          logoUrl: true,
          website: true,
          address: true,
          description: true,
          taxCode: true,
          businessLicenseUrl: true,
          status: true,
          rejectionReason: true,
          verifiedAt: true,
          createdAt: true,
          updatedAt: true,
          verifiedBy: {
            select: {
              id: true,
              fullName: true,
              email: true,
            },
          },
          _count: {
            select: {
              recruiterProfiles: true,
              departments: true,
            },
          },
        },
      }),
    ]);

    return {
      data: companies,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  async getAdminCompanyById(id: string) {
    const company = await this.prisma.company.findFirst({
      where: { id, deletedAt: null },
      include: {
        verifiedBy: {
          select: {
            id: true,
            fullName: true,
            email: true,
          },
        },
        departments: {
          orderBy: { createdAt: 'asc' },
        },
        recruiterProfiles: {
          include: {
            user: {
              select: {
                id: true,
                fullName: true,
                email: true,
                phone: true,
                avatarUrl: true,
                status: true,
                createdAt: true,
              },
            },
            _count: {
              select: {
                jobPostings: true,
              },
            },
          },
        },
      },
    });

    if (!company) {
      throw new NotFoundException(`Không tìm thấy doanh nghiệp với ID: ${id}`);
    }

    return company;
  }

  async verifyCompany(
    id: string,
    dto: VerifyCompanyDto,
    adminUser: AuthenticatedUser,
  ) {
    const company = await this.prisma.company.findFirst({
      where: { id, deletedAt: null },
    });

    if (!company) {
      throw new NotFoundException(`Không tìm thấy doanh nghiệp với ID: ${id}`);
    }

    if (dto.status === VerifyAction.VERIFIED) {
      return this.prisma.company.update({
        where: { id },
        data: {
          status: CompanyVerificationStatus.VERIFIED,
          verifiedAt: new Date(),
          verifiedById: adminUser.id,
          rejectionReason: null,
        },
      });
    } else {
      if (!dto.rejectionReason?.trim()) {
        throw new BadRequestException('Vui lòng nêu rõ lý do từ chối xác thực doanh nghiệp');
      }

      return this.prisma.company.update({
        where: { id },
        data: {
          status: CompanyVerificationStatus.REJECTED,
          verifiedAt: null,
          verifiedById: adminUser.id,
          rejectionReason: dto.rejectionReason.trim(),
        },
      });
    }
  }

  async updateCompanyStatus(id: string, dto: UpdateCompanyStatusDto) {
    const company = await this.prisma.company.findFirst({
      where: { id, deletedAt: null },
    });

    if (!company) {
      throw new NotFoundException(`Không tìm thấy doanh nghiệp với ID: ${id}`);
    }

    return this.prisma.company.update({
      where: { id },
      data: {
        status: dto.status,
      },
    });
  }

  async softDeleteCompany(id: string) {
    const company = await this.prisma.company.findFirst({
      where: { id, deletedAt: null },
      include: {
        recruiterProfiles: {
          include: {
            _count: {
              select: { jobPostings: true },
            },
          },
        },
      },
    });

    if (!company) {
      throw new NotFoundException(`Không tìm thấy doanh nghiệp với ID: ${id}`);
    }

    return this.prisma.company.update({
      where: { id },
      data: {
        deletedAt: new Date(),
        status: CompanyVerificationStatus.SUSPENDED,
      },
    });
  }
}
