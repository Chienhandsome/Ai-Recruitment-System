import {
  BadRequestException,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { TalentPoolService } from './talent-pool.service';
import { TalentResumeService } from './talent-resume.service';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/auth.types';
import { QueryTalentPoolDto } from './dto/query-talent-pool.dto';

/**
 * Talent pool stays in core-service: it searches candidate data (core) and is
 * only gated by the recruiter's package. Packages, orders, payments and
 * entitlements moved to services/billing-service; the gateway routes
 * /api/billing/talent-pool/* here and every other /api/billing/* there.
 */
@ApiTags('Talent pool')
@ApiBearerAuth()
@Controller('billing/talent-pool')
export class TalentPoolController {
  constructor(
    private readonly talentPoolService: TalentPoolService,
    private readonly talentResumeService: TalentResumeService,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @Roles('RECRUITER')
  searchTalentPool(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: QueryTalentPoolDto,
  ) {
    return this.talentPoolService.search(user.id, query);
  }

  @Get(':candidateProfileId')
  @Header('Cache-Control', 'private, no-store')
  @Roles('RECRUITER')
  getTalentProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Param('candidateProfileId', ParseUUIDPipe) candidateProfileId: string,
  ) {
    return this.talentPoolService.getCandidate(user.id, candidateProfileId);
  }

  @Post(':candidateProfileId/unlock')
  @Header('Cache-Control', 'private, no-store')
  @Roles('RECRUITER')
  unlockTalent(
    @CurrentUser() user: AuthenticatedUser,
    @Param('candidateProfileId', ParseUUIDPipe) candidateProfileId: string,
  ) {
    return this.talentPoolService.unlock(user.id, candidateProfileId);
  }

  @Post(':candidateProfileId/resume-access')
  @Roles('RECRUITER')
  @Header('Cache-Control', 'private, no-store')
  accessTalentResume(
    @CurrentUser() user: AuthenticatedUser,
    @Param('candidateProfileId', ParseUUIDPipe) candidateProfileId: string,
    @Query('mode') mode: string = 'preview',
  ) {
    if (mode !== 'preview' && mode !== 'download')
      throw new BadRequestException('mode phải là preview hoặc download.');
    return this.talentResumeService.access(user.id, candidateProfileId, mode);
  }
}
