import { ExecutionContext, Injectable } from '@nestjs/common';
import { ThrottlerGuard, ThrottlerLimitDetail } from '@nestjs/throttler';

/**
 * Global rate-limiting guard tracking requests by trusted client IP and
 * returning localized 429 messages when limits are exceeded.
 */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  protected async shouldSkip(context: ExecutionContext): Promise<boolean> {
    // @SkipThrottle() without args sets THROTTLER:SKIPdefault; honor it across all named throttlers.
    return (
      this.reflector.getAllAndOverride<boolean>('THROTTLER:SKIPdefault', [
        context.getHandler(),
        context.getClass(),
      ]) === true
    );
  }

  protected async getTracker(req: Record<string, any>): Promise<string> {
    if (Array.isArray(req.ips) && req.ips.length > 0) {
      return String(req.ips[0]);
    }
    return String(req.ip || req.socket?.remoteAddress || 'unknown');
  }

  protected async getErrorMessage(
    _context: ExecutionContext,
    _throttlerLimitDetail: ThrottlerLimitDetail,
  ): Promise<string> {
    return 'Bạn thao tác quá nhanh. Vui lòng thử lại sau ít phút.';
  }
}
