import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { PackageAudience } from '@prisma/client';
import type { EntitlementFeatures } from '../../modules/billing/billing.types';
import type { QuotaField } from './billing-contracts';

const TIMEOUT_MS = 4_000;

export interface UsageLog {
  id: string;
  userId: string;
  entitlementId: string;
  featureCode: string;
  requestId: string;
  refType: string | null;
  refId: string | null;
  status: string;
  createdAt: string;
}

export interface ConsumeResult {
  reused: boolean;
  usage: UsageLog;
}

/**
 * HTTP client for billing-service's internal API (Docker network only).
 * Billing errors are rethrown with the SAME status and message, so users see
 * exactly what they saw before the split (e.g. "Đã hết lượt ...").
 */
@Injectable()
export class BillingClient {
  private readonly logger = new Logger(BillingClient.name);

  constructor(private readonly config: ConfigService) {}

  getEffectiveEntitlement(userId: string, audience: PackageAudience) {
    return this.request<EntitlementFeatures>('GET', '/entitlements/effective', {
      query: { userId, audience },
    });
  }

  consumeQuota(body: {
    userId: string;
    audience: PackageAudience;
    featureCode: string;
    requestId: string;
    quotaField: QuotaField;
    refType?: string;
    refId?: string;
    requireTalentPoolAccess?: boolean;
  }) {
    return this.request<ConsumeResult>('POST', '/quota/consume', { body });
  }

  refundQuota(body: {
    userId: string;
    requestId: string;
    quotaField: QuotaField;
  }) {
    return this.request<{ refunded: boolean }>('POST', '/quota/refund', {
      body,
    });
  }

  async findUsage(userId: string, requestId: string): Promise<UsageLog | null> {
    try {
      return await this.request<UsageLog>('GET', '/quota/usage', {
        query: { userId, requestId },
      });
    } catch (error) {
      if (error instanceof NotFoundException) return null;
      throw error;
    }
  }

  listPackages(audience: PackageAudience, includeInactive: boolean) {
    return this.request<unknown[]>('GET', '/packages', {
      query: { audience, includeInactive: String(includeInactive) },
    });
  }

  updatePackage(id: string, dto: unknown) {
    return this.request<unknown>(
      'PATCH',
      `/packages/${encodeURIComponent(id)}`,
      { body: dto },
    );
  }

  listOrders(query: {
    status?: string;
    packageSearch?: string;
    userIds?: string[];
    page: number;
    limit: number;
  }) {
    return this.request<{
      data: Array<Record<string, unknown> & { userId: string }>;
      meta: { total: number; page: number; limit: number; totalPages: number };
    }>('GET', '/orders', {
      query: {
        status: query.status,
        packageSearch: query.packageSearch,
        userIds: query.userIds?.join(','),
        page: String(query.page),
        limit: String(query.limit),
      },
    });
  }

  private async request<T>(
    method: 'GET' | 'POST' | 'PATCH',
    path: string,
    options: {
      query?: Record<string, string | undefined>;
      body?: unknown;
    } = {},
  ): Promise<T> {
    const baseUrl = this.config.get<string>('BILLING_SERVICE_URL');
    const token = this.config.get<string>('INTERNAL_SERVICE_TOKEN');
    if (!baseUrl || !token) {
      throw new ServiceUnavailableException(
        'BILLING_SERVICE_URL / INTERNAL_SERVICE_TOKEN chưa được cấu hình.',
      );
    }

    const url = new URL(`/api/internal/billing${path}`, baseUrl);
    for (const [key, value] of Object.entries(options.query ?? {})) {
      if (value !== undefined && value !== '') url.searchParams.set(key, value);
    }

    let response: Response;
    try {
      response = await fetch(url, {
        method,
        headers: {
          'x-internal-token': token,
          ...(options.body !== undefined
            ? { 'content-type': 'application/json' }
            : {}),
        },
        body:
          options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      this.logger.error(
        `billing-service unreachable (${method} ${path}): ${String(error)}`,
      );
      throw new ServiceUnavailableException(
        'Dịch vụ thanh toán tạm thời không khả dụng. Vui lòng thử lại sau.',
      );
    }

    if (response.ok) {
      return (await response.json()) as T;
    }

    const payload = (await response.json().catch(() => ({}))) as {
      message?: string | string[];
    };
    const message = Array.isArray(payload.message)
      ? payload.message.join(', ')
      : payload.message || `billing-service error ${response.status}`;

    switch (response.status) {
      case 400:
        throw new BadRequestException(message);
      case 403:
        throw new ForbiddenException(message);
      case 404:
        throw new NotFoundException(message);
      default:
        if (response.status >= 500) {
          this.logger.error(
            `billing-service ${response.status} on ${method} ${path}: ${message}`,
          );
          throw new ServiceUnavailableException(
            'Dịch vụ thanh toán tạm thời không khả dụng. Vui lòng thử lại sau.',
          );
        }
        throw new HttpException(message, response.status);
    }
  }
}
