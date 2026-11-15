import {
  Controller,
  Get,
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
} from './dto/update-admin-status.dto';
import { BillingService } from '../billing/billing.service';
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
    private readonly billingService: BillingService,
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
  async getAdminJobs(
    @Query('status') status?: string,
    @Query('search') search?: string,
  ) {
    return this.adminService.getAdminJobs(status, search);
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
  async getAdminUsers(
    @Query('role') role?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
  ) {
    return this.adminService.getAdminUsers(role, status, search);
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
  async getAdminBillingOrders(
    @Query('status') status?: string,
    @Query('search') search?: string,
  ) {
    return this.adminService.getAdminBillingOrders(status, search);
  }

  // --- PACKAGE CONFIG (ADMIN only via class-level @Roles) ---

  @Get('packages')
  @ApiOperation({ summary: 'List packages by audience (including inactive)' })
  @ApiQuery({ name: 'audience', required: false, enum: ['EMPLOYER', 'CANDIDATE'] })
  listPackages(@Query('audience') audience?: string) {
    if (audience === 'EMPLOYER') {
      return this.billingService.listPackages(PackageAudience.EMPLOYER, true);
    }
    if (audience === 'CANDIDATE') {
      return this.billingService.listPackages(PackageAudience.CANDIDATE, true);
    }
    return Promise.all([
      this.billingService.listPackages(PackageAudience.EMPLOYER, true),
      this.billingService.listPackages(PackageAudience.CANDIDATE, true),
    ]).then(([employer, candidate]) => [...employer, ...candidate]);
  }

  @Patch('packages/:id')
  @ApiOperation({ summary: 'Update package price and feature flags' })
  updatePackage(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePackageDto,
  ) {
    return this.billingService.updatePackage(id, dto);
  }
}
