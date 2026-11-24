import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AuthenticatedRequest, AuthenticatedUser } from './auth.types';

const CACHE_MAX_TTL_MS = 60_000;

/**
 * Verifies the Supabase access token locally (JWKS via getClaims), so this
 * service never calls core-service to authenticate a request.
 */
@Injectable()
export class SupabaseJwtGuard implements CanActivate {
  private readonly logger = new Logger(SupabaseJwtGuard.name);
  private readonly client: SupabaseClient | null;
  private readonly cache = new Map<
    string,
    { user: AuthenticatedUser; expiresAt: number }
  >();

  constructor(config: ConfigService) {
    const url = config.get<string>('SUPABASE_URL');
    const key = config.get<string>('SUPABASE_PUBLISHABLE_KEY');
    this.client =
      url && key
        ? createClient(url, key, {
            auth: {
              autoRefreshToken: false,
              detectSessionInUrl: false,
              persistSession: false,
            },
          })
        : null;
    if (!this.client) {
      this.logger.warn('SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY missing: all requests will be rejected.');
    }
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const header = request.headers.authorization;
    const token =
      typeof header === 'string' && header.startsWith('Bearer ')
        ? header.slice('Bearer '.length).trim()
        : '';
    if (!token) {
      throw new UnauthorizedException('A bearer access token is required.');
    }
    request.authUser = await this.verify(token);
    return true;
  }

  private async verify(token: string): Promise<AuthenticatedUser> {
    if (!this.client) {
      throw new ServiceUnavailableException('Supabase Auth is not configured.');
    }
    const now = Date.now();
    const cached = this.cache.get(token);
    if (cached && cached.expiresAt > now) return cached.user;

    const { data, error } = await this.client.auth.getClaims(token);
    const claims = data?.claims as Record<string, unknown> | undefined;
    const id = typeof claims?.sub === 'string' ? claims.sub : '';
    const email = typeof claims?.email === 'string' ? claims.email : '';
    if (error || !id) {
      throw new UnauthorizedException('Invalid or expired access token.');
    }

    const user: AuthenticatedUser = { id, email: email.toLowerCase() };
    const expMs =
      typeof claims?.exp === 'number' ? claims.exp * 1000 : now + CACHE_MAX_TTL_MS;
    if (this.cache.size > 2000) {
      for (const [k, v] of this.cache) if (v.expiresAt <= now) this.cache.delete(k);
    }
    this.cache.set(token, { user, expiresAt: Math.min(now + CACHE_MAX_TTL_MS, expMs) });
    return user;
  }
}
