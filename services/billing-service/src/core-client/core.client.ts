import {
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { BillingContext } from '../contracts/billing-contracts';

const TIMEOUT_MS = 3_000;
const CACHE_TTL_MS = 15_000;

/**
 * Synchronous read of the data billing needs from core-service:
 * roles/status (authorization), recruiter/candidate profile existence
 * (who may buy which package) and job counts (quota display).
 */
@Injectable()
export class CoreClient {
  private readonly logger = new Logger(CoreClient.name);
  private readonly cache = new Map<string, { value: BillingContext; expiresAt: number }>();

  constructor(private readonly config: ConfigService) {}

  async getBillingContext(userId: string, options: { fresh?: boolean } = {}): Promise<BillingContext> {
    const now = Date.now();
    const cached = this.cache.get(userId);
    if (!options.fresh && cached && cached.expiresAt > now) return cached.value;

    const baseUrl = this.config.get<string>('CORE_SERVICE_URL');
    const token = this.config.get<string>('INTERNAL_SERVICE_TOKEN');
    if (!baseUrl || !token) {
      throw new ServiceUnavailableException('CORE_SERVICE_URL / INTERNAL_SERVICE_TOKEN not configured.');
    }

    let response: Response;
    try {
      response = await fetch(new URL(`/api/internal/billing-context/${encodeURIComponent(userId)}`, baseUrl), {
        headers: { 'x-internal-token': token },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      this.logger.error(`core-service unreachable: ${String(error)}`);
      throw new ServiceUnavailableException('Dịch vụ tài khoản tạm thời không khả dụng. Vui lòng thử lại.');
    }

    if (response.status === 404) {
      throw new NotFoundException('Hồ sơ người dùng chưa được khởi tạo trên hệ thống.');
    }
    if (!response.ok) {
      throw new ServiceUnavailableException(`core-service billing-context failed (${response.status}).`);
    }

    const value = (await response.json()) as BillingContext;
    if (this.cache.size > 5000) {
      for (const [key, entry] of this.cache) if (entry.expiresAt <= now) this.cache.delete(key);
    }
    this.cache.set(userId, { value, expiresAt: now + CACHE_TTL_MS });
    return value;
  }
}
