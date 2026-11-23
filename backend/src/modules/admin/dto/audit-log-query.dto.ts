import { IsOptional, IsString } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';

export class AuditLogQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Lọc theo hành động (e.g. UPDATE_USER_STATUS, DELETE_JOB)' })
  @IsOptional()
  @IsString()
  action?: string;

  @ApiPropertyOptional({ description: 'Lọc theo ID người thực hiện' })
  @IsOptional()
  @IsString()
  userId?: string;

  @ApiPropertyOptional({ description: 'Lọc theo thực thể (User, JobPosting, Company...)' })
  @IsOptional()
  @IsString()
  entityName?: string;
}
