import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  ParseUUIDPipe,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiQuery,
} from '@nestjs/swagger';
import { AdminService } from './admin.service';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/auth.types';
import {
  UpdateAdminAccountStatusDto,
  UpdateAdminJobStatusDto,
  UpdateUserRolesDto,
} from './dto/update-admin-status.dto';
import { AdminApplicationQueryDto } from './dto/admin-application.dto';
import { AuditLogQueryDto } from './dto/audit-log-query.dto';
import { BillingClient } from '../../infrastructure/billing/billing.client';
import { UpdatePackageDto } from '../billing/dto/update-package.dto';
import { PackageAudience } from '@prisma/client';

@ApiTags('Admin Workspace')
@ApiBearerAuth()
@UseGuards(SupabaseAuthGuard, RolesGuard)
@Roles('ADMIN')
@Controller('admin')
export class AdminController {
  constructor(
    private readonly adminService: AdminService,
    private readonly billingClient: BillingClient,
  ) {}

  @Get('stats')
  @ApiOperation({ summary: 'Get real-time Admin Dashboard statistics' })
  @ApiResponse({
    status: 200,
    description: 'Return real-time metrics overview',
  })
  async getDashboardStats() {
    return this.adminService.getDashboardStats();
  }

  // --- JOB MODERATION ENDPOINTS ---

  @Get('jobs')
  @ApiOperation({ summary: 'Get all jobs for Admin moderation' })
  @ApiQuery({ name: 'status', required: false, type: String })
  @ApiQuery({ name: 'search', required: false, type: String })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  async getAdminJobs(
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.adminService.getAdminJobs(
      status,
      search,
      page ? parseInt(page, 10) : 1,
      limit ? parseInt(limit, 10) : 10,
    );
  }

  @Patch('jobs/:id/status')
  @ApiOperation({
    summary: 'Moderate job status (PUBLISHED, PAUSED, CLOSED, DRAFT)',
  })
  async updateJobStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateAdminJobStatusDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.adminService.updateJobStatus(
      id,
      body.status,
      body.reason,
      user?.id,
    );
  }

  @Delete('jobs/:id')
  @ApiOperation({ summary: 'Delete a job posting by Admin' })
  async deleteJob(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.adminService.deleteJob(id, user?.id);
  }

  // --- USER MANAGEMENT ENDPOINTS ---

  @Get('users')
  @ApiOperation({ summary: 'Get all users for Admin management' })
  @ApiQuery({ name: 'role', required: false, type: String })
  @ApiQuery({ name: 'status', required: false, type: String })
  @ApiQuery({ name: 'search', required: false, type: String })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  async getAdminUsers(
    @Query('role') role?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.adminService.getAdminUsers(
      role,
      status,
      search,
      page ? parseInt(page, 10) : 1,
      limit ? parseInt(limit, 10) : 10,
    );
  }

  @Patch('users/:id/status')
  @ApiOperation({
    summary: 'Update user account status (ACTIVE, SUSPENDED, LOCKED)',
  })
  async updateUserStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateAdminAccountStatusDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.adminService.updateUserStatus(id, body.status, user?.id);
  }

  @Delete('users/:id')
  @ApiOperation({ summary: 'Delete a user account' })
  async deleteUser(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.adminService.deleteUser(id, user?.id);
  }

  // --- BILLING ORDERS RECONCILIATION ---

  @Get('billing/orders')
  @ApiOperation({
    summary: 'List recent package orders and transactions for reconciliation',
  })
  @ApiQuery({ name: 'status', required: false, type: String })
  @ApiQuery({ name: 'search', required: false, type: String })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  async getAdminBillingOrders(
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.adminService.getAdminBillingOrders(
      status,
      search,
      page ? parseInt(page, 10) : 1,
      limit ? parseInt(limit, 10) : 10,
    );
  }

  // --- PACKAGE CONFIG (ADMIN only via class-level @Roles) ---

  @Get('packages')
  @ApiOperation({ summary: 'List packages by audience (including inactive)' })
  @ApiQuery({ name: 'audience', required: false, enum: ['EMPLOYER', 'CANDIDATE'] })
  listPackages(@Query('audience') audience?: string) {
    if (audience === 'EMPLOYER') {
      return this.billingClient.listPackages(PackageAudience.EMPLOYER, true);
    }
    if (audience === 'CANDIDATE') {
      return this.billingClient.listPackages(PackageAudience.CANDIDATE, true);
    }
    return Promise.all([
      this.billingClient.listPackages(PackageAudience.EMPLOYER, true),
      this.billingClient.listPackages(PackageAudience.CANDIDATE, true),
    ]).then(([employer, candidate]) => [...employer, ...candidate]);
  }

  @Patch('packages/:id')
  @ApiOperation({ summary: 'Update package price and feature flags' })
  updatePackage(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePackageDto,
  ) {
    return this.billingClient.updatePackage(id, dto);
  }

  @Get('applications')
  @ApiOperation({ summary: 'Lấy danh sách hồ sơ ứng tuyển toàn sàn cho Admin' })
  @ApiResponse({ status: 200, description: 'Danh sách hồ sơ ứng tuyển' })
  async getAdminApplications(@Query() query: AdminApplicationQueryDto) {
    return this.adminService.getAdminApplications(query);
  }

  @Get('applications/:id')
  @ApiOperation({ summary: 'Chi tiết hồ sơ ứng tuyển, AI Matching và lịch sử xử lý' })
  @ApiResponse({ status: 200, description: 'Chi tiết hồ sơ ứng tuyển' })
  async getAdminApplicationById(@Param('id', ParseUUIDPipe) id: string) {
    return this.adminService.getAdminApplicationById(id);
  }

  @Patch('users/:id/roles')
  @ApiOperation({ summary: 'Cập nhật phân quyền / vai trò người dùng (ADMIN, RECRUITER, CANDIDATE)' })
  @ApiResponse({ status: 200, description: 'Cập nhật vai trò thành công' })
  async updateUserRoles(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserRolesDto,
    @CurrentUser() adminUser: AuthenticatedUser,
  ) {
    return this.adminService.updateUserRoles(id, dto.roles, adminUser.id);
  }

  @Post('users/:id/force-logout')
  @ApiOperation({ summary: 'Thu hồi phiên đăng nhập tức thì và xóa cache phân quyền của người dùng' })
  @ApiResponse({ status: 200, description: 'Đã thu hồi phiên người dùng' })
  async forceLogoutUser(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() adminUser: AuthenticatedUser,
  ) {
    return this.adminService.forceLogoutUser(id, adminUser.id);
  }

  @Get('audit-logs')
  @ApiOperation({ summary: 'Lấy danh sách nhật ký kiểm toán (Audit Logs) toàn sàn' })
  @ApiResponse({ status: 200, description: 'Danh sách nhật ký kiểm toán' })
  async getAuditLogs(@Query() query: AuditLogQueryDto) {
    return this.adminService.getAuditLogs(query);
  }
}
