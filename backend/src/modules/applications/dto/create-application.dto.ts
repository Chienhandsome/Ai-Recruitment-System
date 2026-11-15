import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

export class CreateApplicationDto {
  @ApiProperty({
    description: 'The ID of the job being applied for',
    example: 'uuid-job-1234',
  })
  @IsUUID()
  @IsNotEmpty()
  jobId!: string;

  @ApiPropertyOptional({
    description:
      'Specific resume ID to use. If omitted, the primary resume is used.',
    example: 'uuid-resume-1234',
  })
  @IsUUID()
  @IsOptional()
  resumeId?: string;

  @ApiPropertyOptional({
    description: 'Optional proof of work URL attached to the application',
  })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  proofUrl?: string;

  @ApiPropertyOptional({
    description: 'Optional cover note / message from candidate',
  })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  coverNote?: string;
}
