import {
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  UseGuards,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { PrismaService } from '../../database/prisma.service';
import { InternalTokenGuard } from '../../common/guards/internal-token.guard';
import type { BillingContext } from '../../infrastructure/billing/billing-contracts';
import { Public } from '../auth/decorators/public.decorator';
import { EntitlementsService } from '../billing/entitlements.service';

/**
 * Data billing-service needs from core (core owns users, profiles and jobs).
 * Service-to-service only: x-internal-token, and the gateway blocks
 * /api/internal/* from the Internet. @Public() skips the user JWT guards.
 */
@ApiExcludeController()
@Public()
@SkipThrottle()
@UseGuards(InternalTokenGuard)
@Controller('internal/billing-context')
export class InternalBillingContextController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly entitlements: EntitlementsService,
  ) {}

  @Get(':userId')
  async getBillingContext(
    @Param('userId', ParseUUIDPipe) userId: string,
  ): Promise<BillingContext> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        status: true,
        userRoles: { select: { role: { select: { code: true } } } },
        recruiterProfile: { select: { id: true } },
        candidateProfile: { select: { id: true } },
      },
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const hasRecruiterProfile = Boolean(user.recruiterProfile);
    const [activeJobCount, jobsCreatedThisMonth] = hasRecruiterProfile
      ? await Promise.all([
          this.entitlements.countActiveJobs(userId),
          this.entitlements.countJobsCreatedThisMonth(userId),
        ])
      : [0, 0];

    return {
      userId,
      status: user.status,
      roles: user.userRoles.map((userRole) => userRole.role.code),
      hasRecruiterProfile,
      hasCandidateProfile: Boolean(user.candidateProfile),
      activeJobCount,
      jobsCreatedThisMonth,
    };
  }
}
