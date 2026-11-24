import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { PackageAudience } from '@prisma/client';
import { CurrentUser } from '../auth/current-user.decorator';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { SupabaseJwtGuard } from '../auth/supabase-jwt.guard';
import type { AuthenticatedUser } from '../auth/auth.types';
import { BillingService } from './billing.service';
import { CreateOrderDto } from './dto/create-order.dto';

const toAudience = (value?: string): PackageAudience | undefined =>
  value === 'EMPLOYER'
    ? PackageAudience.EMPLOYER
    : value === 'CANDIDATE'
      ? PackageAudience.CANDIDATE
      : undefined;

/** Public billing endpoints (no login). Same paths as before the split. */
@Controller('billing')
export class PublicBillingController {
  constructor(private readonly billingService: BillingService) {}

  @Get('packages')
  listPackages(@Query('audience') audience?: string) {
    return this.billingService.listPackages(
      toAudience(audience) === PackageAudience.EMPLOYER
        ? PackageAudience.EMPLOYER
        : PackageAudience.CANDIDATE,
      false,
    );
  }

  /** PayOS calls this; the payload signature is verified inside the service. */
  @Post('webhook/payos')
  payosWebhook(@Body() body: unknown) {
    return this.billingService.handlePayosWebhook(body);
  }
}

/** Authenticated billing endpoints for candidates and recruiters. */
@UseGuards(SupabaseJwtGuard, RolesGuard)
@Roles('CANDIDATE', 'RECRUITER')
@Controller('billing')
export class BillingController {
  constructor(private readonly billingService: BillingService) {}

  @Get('me')
  getMyStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Query('audience') audience?: string,
  ) {
    return this.billingService.getMyStatus(
      user.id,
      toAudience(audience) ?? PackageAudience.CANDIDATE,
    );
  }

  @Post('orders')
  createOrder(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateOrderDto) {
    return this.billingService.createOrder(user.id, dto);
  }

  @Get('orders')
  listOrders(@CurrentUser() user: AuthenticatedUser, @Query('audience') audience?: string) {
    return this.billingService.listMyOrders(user.id, toAudience(audience));
  }

  /** Declared before `orders/:orderId` so "check-status" is not parsed as an id. */
  @Get('orders/check-status')
  checkOrderStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Query('orderCode') orderCode: string,
  ) {
    return this.billingService.checkPayosOrderStatus(user.id, orderCode);
  }

  @Get('orders/:orderId')
  getOrder(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ) {
    return this.billingService.getOrder(user.id, orderId);
  }

  @Post('orders/:orderId/checkout')
  checkout(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Query('path') path?: string,
  ) {
    const checkoutPath = path?.startsWith('/') ? path : '/candidate/billing';
    return this.billingService.checkout(user.id, orderId, checkoutPath);
  }

  @Post('orders/:orderId/mock-pay')
  mockPay(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ) {
    return this.billingService.confirmMockPayment(user.id, orderId);
  }

  @Get('transactions')
  listTransactions(
    @CurrentUser() user: AuthenticatedUser,
    @Query('audience') audience?: string,
  ) {
    return this.billingService.listMyTransactions(user.id, toAudience(audience));
  }
}
