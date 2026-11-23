import { IsOptional, IsString, IsUUID } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';

export class AdminApplicationQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Lọc theo giai đoạn ứng tuyển (ApplicationStage) hoặc ALL' })
  @IsOptional()
  @IsString()
  status?: string;

  @ApiPropertyOptional({ description: 'Lọc theo ID tin tuyển dụng cụ thể' })
  @IsOptional()
  @IsUUID()
  jobId?: string;

  @ApiPropertyOptional({ description: 'Lọc theo ID ứng viên cụ thể' })
  @IsOptional()
  @IsUUID()
  candidateId?: string;
}
