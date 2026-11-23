import {
  Controller,
  Get,
  Patch,
  Delete,
  Param,
  Body,
  Query,
  UseGuards,
  ParseUUIDPipe,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiResponse,
} from '@nestjs/swagger';
import { CompaniesService } from './companies.service';
import {
  AdminCompanyQueryDto,
  VerifyCompanyDto,
  UpdateCompanyStatusDto,
} from './dto/company.dto';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/auth.types';

@ApiTags('Admin Companies KYC')
@ApiBearerAuth()
@UseGuards(SupabaseAuthGuard, RolesGuard)
@Roles('ADMIN')
@Controller('admin/companies')
export class CompaniesController {
  constructor(private readonly companiesService: CompaniesService) {}

  @Get()
  @ApiOperation({ summary: 'Lấy danh sách doanh nghiệp có phân trang, tìm kiếm và lọc trạng thái KYC' })
  @ApiResponse({ status: 200, description: 'Danh sách doanh nghiệp' })
  async getCompanies(@Query() query: AdminCompanyQueryDto) {
    return this.companiesService.getAdminCompanies(query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Chi tiết doanh nghiệp, hồ sơ pháp lý và danh sách recruiters trực thuộc' })
  @ApiResponse({ status: 200, description: 'Chi tiết doanh nghiệp' })
  async getCompanyById(@Param('id', ParseUUIDPipe) id: string) {
    return this.companiesService.getAdminCompanyById(id);
  }

  @Patch(':id/verify')
  @ApiOperation({ summary: 'Phê duyệt hoặc từ chối xác minh KYC doanh nghiệp kèm lý do' })
  @ApiResponse({ status: 200, description: 'Cập nhật xác thực thành công' })
  async verifyCompany(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VerifyCompanyDto,
    @CurrentUser() adminUser: AuthenticatedUser,
  ) {
    return this.companiesService.verifyCompany(id, dto, adminUser);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Khóa hoặc thay đổi trạng thái hoạt động của doanh nghiệp' })
  @ApiResponse({ status: 200, description: 'Cập nhật trạng thái thành công' })
  async updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCompanyStatusDto,
  ) {
    return this.companiesService.updateCompanyStatus(id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Soft delete doanh nghiệp' })
  @ApiResponse({ status: 200, description: 'Doanh nghiệp đã được xóa an toàn' })
  async deleteCompany(@Param('id', ParseUUIDPipe) id: string) {
    return this.companiesService.softDeleteCompany(id);
  }
}
