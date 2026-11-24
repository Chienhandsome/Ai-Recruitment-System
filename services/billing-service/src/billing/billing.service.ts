import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Inject } from '@nestjs/common';
import {
  PackageAudience,
  PackageOrderStatus,
  PaymentProvider,
  PaymentTransactionStatus,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { EntitlementsService } from '../entitlements/entitlements.service';
import { CoreClient } from '../core-client/core.client';
import {
  PAYMENT_PROVIDER,
  type PaymentProviderAdapter,
} from './payment/payment-provider.interface';
import { PayosPaymentProvider } from './payment/payos-payment.provider';
import { CreateOrderDto } from './dto/create-order.dto';
import { UpdatePackageDto } from './dto/update-package.dto';
import {
  PACKAGE_CODES,
  isMockPaymentAllowed,
  snapshotFromPackage,
} from './billing.types';

@Injectable()
export class BillingService {
  private readonly logger = new Logger(BillingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly entitlements: EntitlementsService,
    @Inject(PAYMENT_PROVIDER)
    private readonly paymentProvider: PaymentProviderAdapter,
    private readonly payosProvider: PayosPaymentProvider,
    private readonly core: CoreClient,
  ) {}

  listPackages(audience: PackageAudience, includeInactive = false) {
    return this.prisma.servicePackage.findMany({
      where: {
        audience,
        ...(includeInactive ? {} : { isActive: true }),
      },
      orderBy: { sortOrder: 'asc' },
    });
  }

  /** @deprecated Prefer listPackages(PackageAudience.EMPLOYER) — kept for HR call sites */
  listEmployerPackages(includeInactive = false) {
    return this.listPackages(PackageAudience.EMPLOYER, includeInactive);
  }

  async updatePackage(packageId: string, dto: UpdatePackageDto) {
    const existing = await this.prisma.servicePackage.findUnique({
      where: { id: packageId },
    });
    if (!existing) {
      throw new NotFoundException('Không tìm thấy gói dịch vụ.');
    }

    return this.prisma.servicePackage.update({
      where: { id: packageId },
      data: {
        name: dto.name,
        description: dto.description,
        priceVnd: dto.priceVnd,
        durationDays: dto.durationDays,
        maxActiveJobs: dto.maxActiveJobs,
        monthlyJobCreateLimit: dto.monthlyJobCreateLimit,
        maxApplicantsPerJob: dto.maxApplicantsPerJob,
        cvUnlockQuota: dto.cvUnlockQuota,
        aiRanking: dto.aiRanking,
        advancedFilters: dto.advancedFilters,
        recruitmentStats: dto.recruitmentStats,
        talentPoolAccess: dto.talentPoolAccess,
        jobSeekingAccess: dto.jobSeekingAccess,
        jdFitAnalysis: dto.jdFitAnalysis,
        cvImproveSuggestions: dto.cvImproveSuggestions,
        jdFitQuota: dto.jdFitQuota,
        aiMockInterview: dto.aiMockInterview,
        mockInterviewQuota: dto.mockInterviewQuota,
        isActive: dto.isActive,
        sortOrder: dto.sortOrder,
      },
    });
  }

  async getMyStatus(userId: string, audience: PackageAudience) {
    // Safety net: repair orphaned PAID orders and activate missed PayOS orders.
    await this.healPaidOrdersForUser(userId);
    await this.syncPendingPayosOrdersForUser(userId);
    return this.entitlements.getEntitlementStatus(userId, audience);
  }

  /**
   * Recover any PAID order whose entitlement row was never created.
   */
  async healPaidOrdersForUser(userId: string) {
    const orphaned = await this.prisma.packageOrder.findMany({
      where: {
        userId,
        status: PackageOrderStatus.PAID,
        entitlement: { is: null },
      },
      include: { package: true },
      orderBy: { paidAt: 'desc' },
      take: 5,
    });

    let healed = 0;
    for (const order of orphaned) {
      try {
        await this.ensureEntitlementForOrder(order);
        healed += 1;
        this.logger.warn(
          `Recovered missing entitlement for PAID order ${order.orderCode}`,
        );
      } catch (err) {
        this.logger.error(
          `Failed to recover entitlement for PAID order ${order.orderCode}: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }
    return healed;
  }

  private async ensureEntitlementForOrder(
    order: any,
    tx?: Prisma.TransactionClient,
    fallbackOrder?: any,
  ) {
    const pkg = order.package ?? fallbackOrder?.package;
    if (!pkg) return;

    const featuresSnapshot =
      (order.featuresSnapshot as unknown as ReturnType<
        typeof snapshotFromPackage
      >) ??
      (fallbackOrder?.featuresSnapshot as unknown as ReturnType<
        typeof snapshotFromPackage
      >) ??
      snapshotFromPackage(pkg);

    await this.entitlements.activateFromPaidOrder({
      userId: order.userId,
      packageId: order.packageId,
      orderId: order.id,
      audience: pkg.audience,
      featuresSnapshot,
      durationDaysSnapshot:
        order.durationDaysSnapshot ?? fallbackOrder?.durationDaysSnapshot,
      tx,
    });
  }

  /**
   * Query PayOS for the caller's recent PENDING orders and activate any that are PAID.
   */
  async syncPendingPayosOrdersForUser(userId: string) {
    if (!this.payosProvider.isConfigured()) return 0;

    const pending = await this.prisma.packageOrder.findMany({
      where: {
        userId,
        status: PackageOrderStatus.PENDING,
        expiresAt: { gt: new Date() },
      },
      include: { package: true },
      orderBy: { createdAt: 'desc' },
      take: 5,
    });

    let activated = 0;
    const provider =
      ((PaymentProvider as any).PAYOS as PaymentProvider) ??
      PaymentProvider.MOCK;

    for (const order of pending) {
      try {
        const payosInfo = await this.payosProvider.getPaymentInformation(
          order.orderCode,
        );
        const statusUpper = payosInfo
          ? String(payosInfo.status).toUpperCase()
          : '';
        if (statusUpper === 'CANCELLED' || statusUpper === 'EXPIRED') {
          await this.prisma.packageOrder.updateMany({
            where: { id: order.id, status: PackageOrderStatus.PENDING },
            data: {
              status:
                statusUpper === 'CANCELLED'
                  ? PackageOrderStatus.CANCELLED
                  : PackageOrderStatus.EXPIRED,
            },
          });
          continue;
        }
        const paidAmount = Number(
          (payosInfo as any)?.amountPaid ??
            (payosInfo as any)?.amount ??
            order.amountVnd,
        );
        const paid =
          !!payosInfo &&
          statusUpper === 'PAID' &&
          paidAmount >= order.amountVnd;
        if (!paid) continue;

        await this.completePaidOrder(
          order,
          provider,
          String(
            (payosInfo as any).id ??
              (payosInfo as any).paymentLinkId ??
              order.orderCode,
          ),
          payosInfo,
        );
        activated += 1;
        this.logger.log(
          `Auto-synced PayOS PAID order ${order.orderCode} for user ${userId}`,
        );
      } catch (err) {
        this.logger.warn(
          `Auto-sync failed for order ${order.orderCode}: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }

    return activated;
  }

  async createOrder(userId: string, dto: CreateOrderDto) {
    const pkg = await this.prisma.servicePackage.findFirst({
      where: {
        code: dto.packageCode,
        isActive: true,
      },
    });
    if (!pkg) {
      throw new NotFoundException('Gói dịch vụ không tồn tại hoặc đã tắt.');
    }

    // Profiles live in core-service: ask it instead of reading its tables.
    const context = await this.core.getBillingContext(userId, { fresh: true });
    if (pkg.audience === PackageAudience.EMPLOYER) {
      if (!context.hasRecruiterProfile) {
        throw new ForbiddenException(
          'Chỉ tài khoản nhà tuyển dụng mới mua gói HR.',
        );
      }
    } else {
      if (!context.hasCandidateProfile) {
        throw new ForbiddenException(
          'Chỉ tài khoản ứng viên mới mua gói Candidate.',
        );
      }
    }

    if (
      pkg.code === PACKAGE_CODES.HR_FREE ||
      pkg.code === PACKAGE_CODES.CANDIDATE_FREE ||
      pkg.priceVnd <= 0
    ) {
      throw new BadRequestException(
        'Gói Free là mặc định, không cần thanh toán.',
      );
    }

    const now = new Date();
    let targetAmountVnd = pkg.priceVnd;

    {
      const activeCurrent = await this.prisma.packageEntitlement.findFirst({
        where: {
          userId,
          status: 'ACTIVE',
          endsAt: { gt: now },
          package: {
            audience: pkg.audience,
            code: {
              notIn: [PACKAGE_CODES.HR_FREE, PACKAGE_CODES.CANDIDATE_FREE],
            },
          },
        },
        include: { package: true },
        orderBy: { endsAt: 'desc' },
      });

      if (
        activeCurrent?.package &&
        activeCurrent.package.priceVnd > 0 &&
        activeCurrent.endsAt &&
        activeCurrent.packageId !== pkg.id
      ) {
        if (pkg.priceVnd < activeCurrent.package.priceVnd) {
          throw new BadRequestException(
            'Bạn đang sử dụng gói cao hơn còn thời hạn. Vui lòng sử dụng hết chu kỳ hiện tại trước khi chuyển xuống gói thấp hơn.',
          );
        }
        if (
          pkg.priceVnd > activeCurrent.package.priceVnd &&
          activeCurrent.package.durationDays &&
          activeCurrent.package.durationDays > 0
        ) {
          const remainDays = Math.max(
            0,
            Math.ceil(
              (activeCurrent.endsAt.getTime() - now.getTime()) /
                (24 * 60 * 60 * 1000),
            ),
          );
          const residual = Math.round(
            (activeCurrent.package.priceVnd * remainDays) /
              activeCurrent.package.durationDays,
          );
          targetAmountVnd = Math.max(2000, pkg.priceVnd - residual);
        }
      }
    }

    const pending = await this.prisma.packageOrder.findFirst({
      where: {
        userId,
        packageId: pkg.id,
        status: PackageOrderStatus.PENDING,
        expiresAt: { gt: now },
      },
    });
    if (pending && pending.amountVnd === targetAmountVnd) {
      return this.toOrderResponse(pending, pkg);
    }

    const expiresAt = new Date();
    expiresAt.setHours(expiresAt.getHours() + 2);
    const featuresSnapshot = snapshotFromPackage(pkg);

    const order = await this.prisma.packageOrder.create({
      data: {
        orderCode: this.generateOrderCode(),
        userId,
        packageId: pkg.id,
        amountVnd: targetAmountVnd,
        currency: 'VND',
        status: PackageOrderStatus.PENDING,
        paymentProvider: PaymentProvider.MOCK,
        packageCodeSnapshot: pkg.code,
        durationDaysSnapshot: pkg.durationDays,
        featuresSnapshot: featuresSnapshot as unknown as Prisma.InputJsonValue,
        expiresAt,
      },
    });

    return this.toOrderResponse(order, pkg);
  }

  async checkout(userId: string, orderId: string, checkoutPath: string) {
    const order = await this.findOwnedOrder(userId, orderId);
    if (order.status !== PackageOrderStatus.PENDING) {
      throw new BadRequestException(
        'Đơn hàng không còn ở trạng thái chờ thanh toán.',
      );
    }
    if (order.expiresAt && order.expiresAt < new Date()) {
      await this.prisma.packageOrder.update({
        where: { id: order.id },
        data: { status: PackageOrderStatus.EXPIRED },
      });
      throw new BadRequestException('Đơn hàng đã hết hạn. Vui lòng tạo đơn mới.');
    }

    const siteUrl = process.env.FRONTEND_SITE_URL ?? 'http://localhost:3000';
    let checkout;
    try {
      checkout = await this.paymentProvider.createCheckout({
        orderId: order.id,
        orderCode: order.orderCode,
        amountVnd: order.amountVnd,
        returnUrl: `${siteUrl}${checkoutPath}?orderCode=${order.orderCode}&status=PAID`,
        cancelUrl: `${siteUrl}${checkoutPath}?orderCode=${order.orderCode}&status=CANCELLED`,
      });
    } catch (err: any) {
      this.logger.error(`Checkout provider error: ${err?.message || err}`);
      throw new BadRequestException(
        err?.message ||
          'Không tạo được liên kết thanh toán. Vui lòng thử lại sau.',
      );
    }

    let checkoutUrl = checkout.checkoutUrl;
    if (checkout.provider === PaymentProvider.MOCK) {
      const mockUrl = new URL(`${siteUrl}${checkoutPath}/checkout`);
      mockUrl.searchParams.set('orderId', order.id);
      mockUrl.searchParams.set('session', checkout.providerSessionId);
      checkoutUrl = mockUrl.toString();
    }

    await this.prisma.paymentTransaction.create({
      data: {
        orderId: order.id,
        provider: checkout.provider,
        providerTxnId: checkout.providerSessionId,
        amountVnd: order.amountVnd,
        status: PaymentTransactionStatus.PENDING,
        rawPayload: {
          checkoutUrl,
          sessionId: checkout.providerSessionId,
        } as Prisma.InputJsonValue,
      },
    });

    return {
      orderId: order.id,
      orderCode: order.orderCode,
      amountVnd: order.amountVnd,
      provider: checkout.provider,
      checkoutUrl,
      providerSessionId: checkout.providerSessionId,
    };
  }

  async completePaidOrder(
    order: any,
    provider: PaymentProvider,
    providerTxnId: string,
    rawPayload: any,
  ) {
    const paidAt = new Date();

    // Atomic + idempotent: lock order row and activate entitlement in the SAME transaction.
    const { updatedOrder, alreadyPaid } = await this.prisma.$transaction(
      async (tx) => {
        if ((tx as any).$queryRaw) {
          await (tx as any)
            .$queryRaw`SELECT id FROM package_orders WHERE id = ${order.id} FOR UPDATE`;
        }

        const current = await tx.packageOrder.findUnique({
          where: { id: order.id },
          include: { package: true },
        });
        if (!current) {
          throw new NotFoundException('Không tìm thấy đơn hàng.');
        }

        let updated = current;
        const wasPaid = current.status === PackageOrderStatus.PAID;

        if (!wasPaid) {
          updated = await tx.packageOrder.update({
            where: { id: current.id },
            data: {
              status: PackageOrderStatus.PAID,
              paidAt,
              paymentProvider: provider,
            },
            include: { package: true },
          });

          const pendingTx = await tx.paymentTransaction.findFirst({
            where: {
              orderId: current.id,
              status: PaymentTransactionStatus.PENDING,
            },
            orderBy: { createdAt: 'desc' },
          });

          if (pendingTx) {
            await tx.paymentTransaction.update({
              where: { id: pendingTx.id },
              data: {
                provider,
                providerTxnId,
                status: PaymentTransactionStatus.SUCCESS,
                paidAt,
                rawPayload: (rawPayload ?? {}) as Prisma.InputJsonValue,
              },
            });
          } else {
            await tx.paymentTransaction.create({
              data: {
                orderId: current.id,
                provider,
                providerTxnId,
                amountVnd: current.amountVnd,
                status: PaymentTransactionStatus.SUCCESS,
                paidAt,
                rawPayload: (rawPayload ?? {}) as Prisma.InputJsonValue,
              },
            });
          }
        }

        await this.ensureEntitlementForOrder(updated, tx, order);

        return { updatedOrder: updated, alreadyPaid: wasPaid };
      },
    );

    if (alreadyPaid) {
      this.logger.log(
        `Order ${updatedOrder.orderCode} already PAID — ensured entitlement is active.`,
      );
    } else {
      // After commit: let core drop cached features so new limits apply immediately.
      this.entitlements.notifyChanged(
        updatedOrder.userId,
        updatedOrder.package.audience,
        'ACTIVATED',
      );
    }

    return updatedOrder;
  }

  async confirmMockPayment(userId: string, orderId: string) {
    if (!isMockPaymentAllowed()) {
      throw new ForbiddenException(
        'Mock payment bị tắt trên môi trường production.',
      );
    }

    if (!this.paymentProvider.confirmMockPayment) {
      throw new BadRequestException(
        'Nhà cung cấp thanh toán hiện tại không hỗ trợ xác nhận sandbox.',
      );
    }

    const order = await this.findOwnedOrder(userId, orderId);
    const audience = order.package.audience;

    if (order.status === PackageOrderStatus.PAID) {
      await this.ensureEntitlementForOrder(order);
      const entitlement = await this.entitlements.getEntitlementStatus(
        userId,
        audience,
      );
      return {
        order: this.toOrderResponse(order, order.package),
        entitlement,
        alreadyPaid: true,
      };
    }
    if (order.status !== PackageOrderStatus.PENDING) {
      throw new BadRequestException('Không thể thanh toán đơn hàng này.');
    }
    if (order.expiresAt && order.expiresAt < new Date()) {
      await this.prisma.packageOrder.update({
        where: { id: order.id },
        data: { status: PackageOrderStatus.EXPIRED },
      });
      throw new BadRequestException('Đơn hàng đã hết hạn.');
    }

    const confirm = await this.paymentProvider.confirmMockPayment(order.id);
    const result = await this.completePaidOrder(
      order,
      confirm.provider,
      confirm.providerTxnId,
      confirm.rawPayload,
    );

    const entitlement = await this.entitlements.getEntitlementStatus(
      userId,
      audience,
    );

    return {
      order: this.toOrderResponse(result, result.package),
      entitlement,
      alreadyPaid: false,
    };
  }

  async handlePayosWebhook(body: any) {
    let webhookData: any = body;
    if (this.paymentProvider instanceof PayosPaymentProvider) {
      if (this.paymentProvider.isConfigured()) {
        try {
          webhookData = await this.paymentProvider.verifyWebhook(body);
        } catch (err: any) {
          this.logger.error(`PayOS webhook signature verification failed: ${err.message}`);
          throw new BadRequestException('Chữ ký Webhook PayOS không hợp lệ hoặc dữ liệu bị giả mạo.');
        }
      } else {
        // When running in production, missing PayOS config is a fatal security condition
        if (process.env.NODE_ENV === 'production') {
          throw new UnauthorizedException('PayOS chưa được cấu hình khóa bảo mật trên môi trường Production.');
        }
        this.logger.warn('PayOS keys not configured, accepting unverified payload in development sandbox only.');
        webhookData = body?.data ?? body;
      }
    } else {
      if (process.env.NODE_ENV === 'production') {
        throw new BadRequestException('Phương thức thanh toán không hợp lệ.');
      }
      webhookData = body?.data ?? body;
    }

    const orderCode = webhookData?.orderCode ?? body?.data?.orderCode;
    if (!orderCode) {
      this.logger.warn('PayOS webhook missing orderCode.');
      throw new BadRequestException('Webhook payload thiếu orderCode.');
    }

    const orderCodeStr = String(orderCode);
    const order = await this.prisma.packageOrder.findFirst({
      where: {
        OR: [{ orderCode: orderCodeStr }, { id: orderCodeStr }],
      },
      include: { package: true },
    });

    if (!order) {
      if (orderCodeStr === '123') {
        this.logger.log('PayOS webhook verification test ping acknowledged (orderCode 123).');
        return { success: true, testPing: true };
      }
      this.logger.warn(`PayOS webhook: Order not found for orderCode ${orderCodeStr}`);
      throw new NotFoundException(`Không tìm thấy đơn hàng với mã ${orderCodeStr}`);
    }

    // Verify payment amount matches order to prevent underpayment attacks
    if (webhookData?.amount !== undefined && order.amountVnd !== Number(webhookData.amount)) {
      this.logger.error(
        `PayOS webhook amount mismatch for order ${order.orderCode}: expected ${order.amountVnd}, received ${webhookData.amount}`,
      );
      throw new BadRequestException('Số tiền thanh toán không khớp với đơn hàng.');
    }

    const isSuccess =
      webhookData?.code === '00' ||
      body?.code === '00' ||
      body?.success === true ||
      webhookData?.desc?.toLowerCase?.() === 'thành công';

    if (isSuccess) {
      if (order.status === PackageOrderStatus.PENDING) {
        const provider =
          ((PaymentProvider as any).PAYOS as PaymentProvider) ??
          PaymentProvider.MOCK;
        await this.completePaidOrder(
          order,
          provider,
          String(webhookData?.paymentLinkId ?? webhookData?.reference ?? order.orderCode),
          webhookData,
        );
        this.logger.log(`PayOS webhook: Order ${order.orderCode} successfully paid and entitlement activated.`);
      } else if (order.status === PackageOrderStatus.PAID) {
        await this.ensureEntitlementForOrder(order);
      } else {
        this.logger.warn(
          `PayOS webhook ignored for order ${order.orderCode} in terminal status ${order.status}`,
        );
      }
    }

    return { success: true };
  }

  async checkPayosOrderStatus(userId: string, orderCodeOrId: string) {
    const order = await this.prisma.packageOrder.findFirst({
      where: {
        userId,
        OR: [{ id: orderCodeOrId }, { orderCode: orderCodeOrId }],
      },
      include: { package: true },
    });

    if (!order) {
      throw new NotFoundException('Không tìm thấy đơn hàng.');
    }

    const buildPaidResponse = async (paidOrder: typeof order) => {
      await this.ensureEntitlementForOrder(paidOrder);
      const entitlement = await this.entitlements.getEntitlementStatus(
        userId,
        paidOrder.package.audience,
      );
      return {
        order: this.toOrderResponse(paidOrder, paidOrder.package),
        entitlement,
        isPaid: true as const,
      };
    };

    if (order.status === PackageOrderStatus.PAID) {
      return buildPaidResponse(order);
    }

    // Prefer concrete PayOS provider (injected) — do not rely on instanceof of the adapter token.
    if (this.payosProvider.isConfigured()) {
      const payosInfo = await this.payosProvider.getPaymentInformation(
        order.orderCode,
      );
      const statusUpper = payosInfo
        ? String(payosInfo.status).toUpperCase()
        : '';
      if (
        (statusUpper === 'CANCELLED' || statusUpper === 'EXPIRED') &&
        order.status === PackageOrderStatus.PENDING
      ) {
        order.status =
          statusUpper === 'CANCELLED'
            ? PackageOrderStatus.CANCELLED
            : PackageOrderStatus.EXPIRED;
        await this.prisma.packageOrder.updateMany({
          where: { id: order.id, status: PackageOrderStatus.PENDING },
          data: { status: order.status },
        });
      }
      const paidAmount = Number(
        (payosInfo as any)?.amountPaid ??
          (payosInfo as any)?.amount ??
          order.amountVnd,
      );
      if (
        payosInfo &&
        statusUpper === 'PAID' &&
        paidAmount >= order.amountVnd
      ) {
        const provider =
          ((PaymentProvider as any).PAYOS as PaymentProvider) ??
          PaymentProvider.MOCK;
        try {
          const completed = await this.completePaidOrder(
            order,
            provider,
            String(
              (payosInfo as any).id ??
                (payosInfo as any).paymentLinkId ??
                order.orderCode,
            ),
            payosInfo,
          );
          return buildPaidResponse(completed);
        } catch (err) {
          // Another request (webhook / Strict Mode) may have finished first.
          this.logger.warn(
            `checkPayosOrderStatus complete race for ${order.orderCode}: ${
              err instanceof Error ? err.message : String(err)
            }`,
          );
          const refreshed = await this.prisma.packageOrder.findFirst({
            where: { id: order.id, userId },
            include: { package: true },
          });
          if (refreshed?.status === PackageOrderStatus.PAID) {
            return buildPaidResponse(refreshed);
          }
          throw err;
        }
      }
    }

    const entitlement = await this.entitlements.getEntitlementStatus(
      userId,
      order.package.audience,
    );
    return {
      order: this.toOrderResponse(order, order.package),
      entitlement,
      isPaid: false,
    };
  }

  async getOrder(userId: string, orderId: string) {
    const order = await this.findOwnedOrder(userId, orderId);
    return this.toOrderResponse(order, order.package);
  }

  async listMyOrders(userId: string, audience?: PackageAudience) {
    const orders = await this.prisma.packageOrder.findMany({
      where: {
        userId,
        ...(audience ? { package: { audience } } : {}),
      },
      include: { package: true },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return orders.map((o) => this.toOrderResponse(o, o.package));
  }

  async listMyTransactions(userId: string, audience?: PackageAudience) {
    return this.prisma.paymentTransaction.findMany({
      where: {
        order: {
          userId,
          ...(audience ? { package: { audience } } : {}),
        },
      },
      include: {
        order: {
          select: {
            id: true,
            orderCode: true,
            status: true,
            package: { select: { code: true, name: true, audience: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  /**
   * Admin order list (called by core admin via the internal API). User search is
   * resolved in core (it owns users) and passed in as userIds.
   */
  async listOrdersForAdmin(params: {
    status?: string;
    packageSearch?: string;
    userIds?: string[];
    page?: number;
    limit?: number;
  }) {
    const page = Math.max(1, Number(params.page) || 1);
    const take = Math.min(100, Math.max(1, Number(params.limit) || 10));
    const where: Prisma.PackageOrderWhereInput = {};

    if (params.status && params.status !== 'ALL') {
      const statuses = Object.values(PackageOrderStatus) as string[];
      if (!statuses.includes(params.status)) {
        throw new BadRequestException('Trạng thái đơn hàng không hợp lệ.');
      }
      where.status = params.status as PackageOrderStatus;
    }

    const or: Prisma.PackageOrderWhereInput[] = [];
    if (params.userIds?.length) or.push({ userId: { in: params.userIds } });
    const q = params.packageSearch?.trim();
    if (q) {
      or.push(
        { package: { code: { contains: q, mode: 'insensitive' } } },
        { package: { name: { contains: q, mode: 'insensitive' } } },
      );
    }
    if (or.length) where.OR = or;

    const [total, orders] = await Promise.all([
      this.prisma.packageOrder.count({ where }),
      this.prisma.packageOrder.findMany({
        where,
        include: {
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
        skip: (page - 1) * take,
        take,
      }),
    ]);

    return {
      data: orders,
      meta: { total, page, limit: take, totalPages: Math.ceil(total / take) || 1 },
    };
  }

  private async findOwnedOrder(userId: string, orderId: string) {
    const order = await this.prisma.packageOrder.findFirst({
      where: { id: orderId, userId },
      include: { package: true },
    });
    if (!order) {
      throw new NotFoundException('Không tìm thấy đơn hàng.');
    }
    return order;
  }

  private generateOrderCode(): string {
    const now = Date.now();
    const rand = Math.floor(10 + Math.random() * 90);
    return `${now}${rand}`;
  }

  private toOrderResponse(
    order: {
      id: string;
      orderCode: string;
      amountVnd: number;
      currency: string;
      status: PackageOrderStatus;
      paymentProvider: PaymentProvider;
      packageCodeSnapshot?: string;
      durationDaysSnapshot?: number | null;
      featuresSnapshot?: unknown;
      expiresAt: Date | null;
      paidAt: Date | null;
      createdAt: Date;
    },
    pkg: {
      id: string;
      code: string;
      name: string;
      durationDays: number | null;
      audience?: PackageAudience;
    },
  ) {
    return {
      id: order.id,
      orderCode: order.orderCode,
      amountVnd: order.amountVnd,
      currency: order.currency,
      status: order.status,
      paymentProvider: order.paymentProvider,
      packageCodeSnapshot: order.packageCodeSnapshot ?? pkg.code,
      durationDaysSnapshot: order.durationDaysSnapshot ?? pkg.durationDays,
      featuresSnapshot: order.featuresSnapshot ?? null,
      expiresAt: order.expiresAt,
      paidAt: order.paidAt,
      createdAt: order.createdAt,
      package: {
        id: pkg.id,
        code: pkg.code,
        name: pkg.name,
        durationDays: pkg.durationDays,
        audience: pkg.audience,
      },
    };
  }
}
