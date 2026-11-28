import {
  Controller,
  Delete,
  Get,
  Put,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import type { AuthenticatedUser } from '../auth/auth.types';
import { SupabaseAuthService } from '../auth/supabase-auth.service';
import { QueryCandidateJobDto } from './dto/query-candidate-job.dto';
import { JobsService } from './jobs.service';

@ApiTags('Candidate Jobs')
@ApiBearerAuth()
@Controller('candidate/jobs')
export class CandidateJobsController {
  constructor(
    private readonly jobsService: JobsService,
    private readonly supabaseAuthService: SupabaseAuthService,
  ) {}

  @Get()
  @Public()
  @ApiOperation({ summary: 'Browse active published jobs (Public)' })
  @ApiResponse({ status: 200, description: 'Return paginated active jobs' })
  findAll(@Query() query: QueryCandidateJobDto) {
    return this.jobsService.findCandidateJobs(query);
  }

  @Get('recommended')
  @Roles('CANDIDATE')
  @ApiOperation({
    summary: 'Get personalized job recommendations for the candidate',
  })
  @ApiResponse({
    status: 200,
    description: 'Return recommended active jobs matching candidate profile',
  })
  findRecommended(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: QueryCandidateJobDto,
  ) {
    return this.jobsService.findRecommendedCandidateJobs(user.id, query);
  }

  @Get('saved')
  @Roles('CANDIDATE')
  @ApiOperation({ summary: 'List jobs saved by the candidate' })
  listSaved(@CurrentUser() user: AuthenticatedUser) {
    return this.jobsService.listSavedJobs(user.id);
  }

  @Get('saved/ids')
  @Roles('CANDIDATE')
  @ApiOperation({ summary: 'IDs of jobs saved by the candidate' })
  listSavedIds(@CurrentUser() user: AuthenticatedUser) {
    return this.jobsService.listSavedJobIds(user.id);
  }

  @Put(':id/save')
  @Roles('CANDIDATE')
  @ApiOperation({ summary: 'Save a job (idempotent)' })
  save(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.jobsService.saveJob(user.id, id);
  }

  @Delete(':id/save')
  @Roles('CANDIDATE')
  @ApiOperation({ summary: 'Remove a saved job (idempotent)' })
  unsave(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.jobsService.unsaveJob(user.id, id);
  }

  @Get(':id')
  @Public()
  @ApiOperation({ summary: 'Get an active published job for a candidate or guest' })
  @ApiResponse({
    status: 200,
    description: 'Return candidate-safe job details',
  })
  @ApiResponse({ status: 404, description: 'Job is unavailable' })
  async findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    let userId: string | null = null;
    const authHeader = req.headers['authorization'];
    if (authHeader?.startsWith('Bearer ')) {
      const token = authHeader.slice('Bearer '.length).trim();
      if (token) {
        try {
          const authUser = await this.supabaseAuthService.verifyAccessToken(token);
          userId = authUser.id;
        } catch {
          userId = null;
        }
      }
    }
    return this.jobsService.findCandidateJobById(id, userId);
  }
}
