import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { CoreClient } from '../core-client/core.client';
import type { AuthenticatedRequest } from './auth.types';

export const REQUIRED_ROLES_KEY = 'billing:required-roles';
export const Roles = (...roles: string[]) => SetMetadata(REQUIRED_ROLES_KEY, roles);

/**
 * Same rules as core RolesGuard: the account must be ACTIVE and hold one of the
 * required roles. Roles live in core, so they are read via the internal API.
 * Must run after SupabaseJwtGuard.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly core: CoreClient,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.authUser) {
      throw new UnauthorizedException('Authenticated user is unavailable.');
    }

    const billingContext = await this.core.getBillingContext(request.authUser.id);
    if (billingContext.status !== 'ACTIVE') {
      throw new ForbiddenException(
        `Tài khoản của bạn đang ở trạng thái ${billingContext.status.toLowerCase()} (bị khóa hoặc tạm ngưng hoạt động).`,
      );
    }

    const required = this.reflector.getAllAndOverride<string[]>(REQUIRED_ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (required?.length && !required.some((role) => billingContext.roles.includes(role))) {
      throw new ForbiddenException('Bạn không có quyền truy cập tài nguyên này.');
    }
    return true;
  }
}
