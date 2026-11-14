import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsEnum,
  IsNumber,
  IsUUID,
  IsArray,
  ValidateNested,
  IsObject,
  IsBoolean,
  Min,
  Max,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  EmploymentType,
  ExperienceLevel,
  LevelRequirementMode,
  SkillRequirementType,
  WorkingModel,
  ProofType,
  JobCloseReason,
} from '@prisma/client';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class JobSkillDto {
  @ApiProperty({ description: 'ID of the skill' })
  @IsUUID()
  skillId!: string;

  @ApiProperty({
    enum: SkillRequirementType,
    default: SkillRequirementType.MANDATORY,
  })
  @IsEnum(SkillRequirementType)
  requirementType!: SkillRequirementType;
}

export class JobCertificateDto {
  @ApiProperty({ description: 'Name of the certificate' })
  @IsString()
  @IsNotEmpty()
  certificateName!: string;

  @ApiProperty({
    enum: SkillRequirementType,
    default: SkillRequirementType.MANDATORY,
  })
  @IsEnum(SkillRequirementType)
  requirementType!: SkillRequirementType;
}

export class JobLanguageDto {
  @ApiProperty({ description: 'Required or preferred language' })
  @IsString()
  @IsNotEmpty()
  language!: string;

  @ApiPropertyOptional({ description: 'Minimum proficiency level (e.g. IELTS 6.5, N2)' })
  @IsOptional()
  @IsString()
  proficiency?: string;

  @ApiProperty({
    enum: SkillRequirementType,
    default: SkillRequirementType.PREFERRED,
  })
  @IsEnum(SkillRequirementType)
  requirementType!: SkillRequirementType;
}

export class CreateJobDto {
  @ApiProperty({ description: 'Title of the job' })
  @IsString()
  @IsNotEmpty()
  title!: string;

  @ApiPropertyOptional({ description: 'Department ID' })
  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @ApiProperty({ description: 'Job description (HTML/Markdown)' })
  @IsString()
  @IsNotEmpty()
  description!: string;

  @ApiPropertyOptional({ description: 'Job requirements' })
  @IsOptional()
  @IsString()
  requirements?: string;

  @ApiPropertyOptional({ description: 'Benefits offered' })
  @IsOptional()
  @IsString()
  benefits?: string;

  @ApiPropertyOptional({
    enum: EmploymentType,
    default: EmploymentType.FULL_TIME,
  })
  @IsOptional()
  @IsEnum(EmploymentType)
  employmentType?: EmploymentType;

  @ApiPropertyOptional({
    enum: ExperienceLevel,
    default: ExperienceLevel.JUNIOR,
  })
  @IsOptional()
  @IsEnum(ExperienceLevel)
  experienceLevel?: ExperienceLevel;

  @ApiPropertyOptional({ description: 'Minimum salary' })
  @IsOptional()
  @IsNumber()
  minSalary?: number;

  @ApiPropertyOptional({ description: 'Maximum salary' })
  @IsOptional()
  @IsNumber()
  maxSalary?: number;

  @ApiPropertyOptional({ description: 'Currency', default: 'VND' })
  @IsOptional()
  @IsString()
  currency?: string;

  @ApiPropertyOptional({ description: 'Location (Remote, Office, etc.)' })
  @IsOptional()
  @IsString()
  location?: string;

  @ApiPropertyOptional({ enum: WorkingModel, default: WorkingModel.ON_SITE })
  @IsOptional()
  @IsEnum(WorkingModel)
  workingModel?: WorkingModel;

  @ApiPropertyOptional({ description: 'Requires proof of work / portfolio' })
  @IsOptional()
  @IsBoolean()
  requiresProofOfWork?: boolean;

  @ApiPropertyOptional({ enum: ProofType })
  @IsOptional()
  @IsEnum(ProofType)
  proofOfWorkType?: ProofType;

  @ApiPropertyOptional({ description: 'Job Category ID' })
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional({ description: 'Expiry date' })
  @IsOptional()
  @IsString()
  expiryDate?: string;

  @ApiPropertyOptional({ description: 'Target number of hires', default: 1 })
  @IsOptional()
  @IsNumber()
  @Min(1)
  targetHires?: number;

  @ApiPropertyOptional({ description: 'Automatically close job when target hires quota is reached', default: true })
  @IsOptional()
  @IsBoolean()
  autoCloseOnQuota?: boolean;

  @ApiPropertyOptional({ enum: JobCloseReason, description: 'Reason for closing the job' })
  @IsOptional()
  @IsEnum(JobCloseReason)
  closeReason?: JobCloseReason;

  @ApiPropertyOptional({ description: 'Required experience in years' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  requiredExperienceYears?: number;

  @ApiPropertyOptional({
    enum: LevelRequirementMode,
    default: LevelRequirementMode.ADVISORY,
    description: 'Whether an experience-level gap is advisory or required',
  })
  @IsOptional()
  @IsEnum(LevelRequirementMode)
  levelRequirementMode?: LevelRequirementMode;

  @ApiPropertyOptional({ description: 'AI Shortlist Threshold' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  autoShortlistThreshold?: number;

  @ApiPropertyOptional({ description: 'AI Reject Threshold' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  autoRejectThreshold?: number;

  @ApiPropertyOptional({
    description: 'Reject on missing mandatory requirement',
  })
  @IsOptional()
  @IsBoolean()
  rejectOnMissingMandatory?: boolean;

  @ApiPropertyOptional({ description: 'Skill weight (0-100)' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  skillWeight?: number;

  @ApiPropertyOptional({ description: 'Experience weight (0-100)' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  experienceWeight?: number;

  @ApiPropertyOptional({ description: 'Education weight (0-100)' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  educationWeight?: number;

  @ApiPropertyOptional({ description: 'Other weight (0-100)' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  otherWeight?: number;

  @ApiPropertyOptional({ description: 'Skills associated with this job' })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => JobSkillDto)
  skills?: JobSkillDto[];

  @ApiPropertyOptional({ description: 'Certifications required for this job' })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => JobCertificateDto)
  certificates?: JobCertificateDto[];

  @ApiPropertyOptional({
    type: [JobLanguageDto],
    description: 'List of required or preferred languages',
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => JobLanguageDto)
  languages?: JobLanguageDto[];
}
