import { AccountStatus, JobStatus } from '@prisma/client';
import { ApiProperty } from '@nestjs/swagger';
import { IsArray, IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';

export class UpdateAdminJobStatusDto {
  @ApiProperty({ enum: JobStatus })
  @IsEnum(JobStatus)
  status!: JobStatus;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class UpdateAdminAccountStatusDto {
  @ApiProperty({ enum: AccountStatus })
  @IsEnum(AccountStatus)
  status!: AccountStatus;
}

export class UpdateUserRolesDto {
  @ApiProperty({ type: [String], description: 'Danh sách mã vai trò (e.g. ADMIN, RECRUITER, CANDIDATE)' })
  @IsArray()
  @IsString({ each: true })
  roles!: string[];
}
