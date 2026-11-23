import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  UseInterceptors,
  ParseUUIDPipe,
} from '@nestjs/common';
import { CacheInterceptor } from '@nestjs/cache-manager';
import { ApiTags, ApiOperation, ApiResponse, ApiQuery } from '@nestjs/swagger';
import { SkillsService } from './skills.service';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import {
  CreateSkillDto,
  UpdateSkillDto,
  AddSkillAliasDto,
  MapUnrecognizedSkillDto,
  ApproveUnrecognizedSkillDto,
} from './dto/skill.dto';

@ApiTags('Skills & Categories')
@Controller()
export class SkillsController {
  constructor(private readonly skillsService: SkillsService) {}

  @Public()
  @UseInterceptors(CacheInterceptor)
  @Get('categories')
  @ApiOperation({ summary: 'Get all skill categories' })
  @ApiResponse({ status: 200, description: 'Return list of skill categories' })
  async getCategories() {
    return this.skillsService.getCategories();
  }

  @Public()
  @Get('skills')
  @ApiOperation({ summary: 'Get active skills by category or search term (searches name & aliases)' })
  @ApiQuery({ name: 'categoryId', required: false, type: String })
  @ApiQuery({ name: 'search', required: false, type: String })
  @ApiResponse({ status: 200, description: 'Return list of matching skills' })
  async getSkills(
    @Query('categoryId') categoryId?: string,
    @Query('search') search?: string,
  ) {
    return this.skillsService.getSkills(categoryId, search);
  }

  @Post('skills')
  @Roles('ADMIN')
  @UseGuards(SupabaseAuthGuard, RolesGuard)
  @ApiOperation({ summary: 'Create a new custom skill' })
  @ApiResponse({ status: 201, description: 'Skill created successfully' })
  async createSkill(@Body() dto: CreateSkillDto) {
    return this.skillsService.createSkill(dto.name, dto.categoryId);
  }

  @Patch('skills/:id')
  @Roles('ADMIN')
  @UseGuards(SupabaseAuthGuard, RolesGuard)
  @ApiOperation({ summary: 'Update skill details (name, categoryId, type)' })
  async updateSkill(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSkillDto,
  ) {
    return this.skillsService.updateSkill(id, dto.name, dto.categoryId, dto.type);
  }

  @Post('skills/:id/aliases')
  @Roles('ADMIN')
  @UseGuards(SupabaseAuthGuard, RolesGuard)
  @ApiOperation({ summary: 'Add an alias to a skill' })
  async addSkillAlias(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddSkillAliasDto,
  ) {
    return this.skillsService.addSkillAlias(id, dto.aliasName);
  }

  @Delete('skills/aliases/:aliasId')
  @Roles('ADMIN')
  @UseGuards(SupabaseAuthGuard, RolesGuard)
  @ApiOperation({ summary: 'Delete a skill alias' })
  async deleteSkillAlias(@Param('aliasId', ParseUUIDPipe) aliasId: string) {
    return this.skillsService.deleteSkillAlias(aliasId);
  }

  // --- UNRECOGNIZED SKILLS (ADMIN) ---

  @Roles('ADMIN')
  @UseGuards(SupabaseAuthGuard, RolesGuard)
  @Get('skills/unrecognized')
  @ApiOperation({ summary: 'Get unrecognized skills pending review' })
  async getUnrecognizedSkills() {
    return this.skillsService.getUnrecognizedSkills();
  }

  @Post('skills/unrecognized/:id/map')
  @Roles('ADMIN')
  @UseGuards(SupabaseAuthGuard, RolesGuard)
  @ApiOperation({ summary: 'Map unrecognized skill to an existing skill as an alias' })
  async mapUnrecognizedSkill(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MapUnrecognizedSkillDto,
  ) {
    return this.skillsService.mapUnrecognizedSkill(id, dto.targetSkillId);
  }

  @Post('skills/unrecognized/:id/approve')
  @Roles('ADMIN')
  @UseGuards(SupabaseAuthGuard, RolesGuard)
  @ApiOperation({ summary: 'Approve unrecognized skill as a new skill' })
  async approveUnrecognizedSkill(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApproveUnrecognizedSkillDto,
  ) {
    return this.skillsService.approveUnrecognizedSkill(id, dto.categoryId);
  }

  @Delete('skills/unrecognized/:id')
  @Roles('ADMIN')
  @UseGuards(SupabaseAuthGuard, RolesGuard)
  @ApiOperation({ summary: 'Reject unrecognized skill' })
  async rejectUnrecognizedSkill(@Param('id', ParseUUIDPipe) id: string) {
    return this.skillsService.rejectUnrecognizedSkill(id);
  }
}
