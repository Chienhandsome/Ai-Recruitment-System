import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { PackageAudience } from '@prisma/client';
import { InternalTokenGuard } from '../auth/internal-token.guard';
import { BillingService } from '../billing/billing.service';
import { UpdatePackageDto } from '../billing/dto/update-package.dto';
import { EntitlementsService } from '../entitlements/entitlements.service';
import type { QuotaField } from '../contracts/billing-contracts';

const parseAudience = (value?: string): PackageAudience => {
  if (value === PackageAudience.EMPLOYER || value === PackageAudience.CANDIDATE) return value;
  throw new BadRequestException('audience must be EMPLOYER or CANDIDATE');
};

interface ConsumeBody {
  userId: string;
  audience: string;
  featureCode: string;
  requestId: string;
  quotaField: QuotaField;
  refType?: string;
  refId?: string;
  requireTalentPoolAccess?: boolean;
}

/**
 * Synchronous API for core-service (Docker network only; the gateway blocks
 * /api/internal/*). Errors keep their HTTP status and message so core can
 * rethrow them unchanged to the user.
 */
@UseGuards(InternalTokenGuard)
@Controller('internal/billing')
export class InternalBillingController {
  constructor(
    private readonly entitlements: EntitlementsService,
    private readonly billing: BillingService,
  ) {}

  @Get('entitlements/effective')
  getEffective(
    @Query('userId', new ParseUUIDPipe()) userId: string,
    @Query('audience') audience?: string,
  ) {
    return this.entitlements.getEffectiveEntitlement(userId, parseAudience(audience));
  }

  @Post('quota/consume')
  @HttpCode(200)
  consume(@Body() body: ConsumeBody) {
    if (!body?.userId || !body.requestId || !body.featureCode) {
      throw new BadRequestException('userId, requestId and featureCode are required');
    }
    return this.entitlements.consumeQuotaAtomically({
      ...body,
      audience: parseAudience(body.audience),
    });
  }

  @Post('quota/refund')
  @HttpCode(200)
  refund(@Body() body: { userId: string; requestId: string; quotaField: QuotaField }) {
    if (!body?.userId || !body.requestId) {
      throw new BadRequestException('userId and requestId are required');
    }
    return this.entitlements.refundQuotaForRequest(body);
  }

  @Get('quota/usage')
  async findUsage(
    @Query('userId', new ParseUUIDPipe()) userId: string,
    @Query('requestId') requestId?: string,
  ) {
    if (!requestId) throw new BadRequestException('requestId is required');
    const usage = await this.entitlements.findUsageByRequestId(userId, requestId);
    if (!usage) throw new NotFoundException('usage not found');
    return usage;
  }

  // --- admin (core admin module proxies these) ---

  @Get('packages')
  listPackages(
    @Query('audience') audience?: string,
    @Query('includeInactive') includeInactive?: string,
  ) {
    return this.billing.listPackages(parseAudience(audience), includeInactive === 'true');
  }

  @Patch('packages/:id')
  updatePackage(@Param('id') id: string, @Body() dto: UpdatePackageDto) {
    return this.billing.updatePackage(id, dto);
  }

  @Get('orders')
  listOrders(
    @Query('status') status?: string,
    @Query('packageSearch') packageSearch?: string,
    @Query('userIds') userIds?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.billing.listOrdersForAdmin({
      status,
      packageSearch,
      userIds: userIds ? userIds.split(',').filter(Boolean) : undefined,
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 10,
    });
  }
}
