import { IsEnum, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CompanyVerificationStatus } from '@prisma/client';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';

export enum VerifyAction {
  VERIFIED = 'VERIFIED',
  REJECTED = 'REJECTED',
}

export class VerifyCompanyDto {
  @ApiProperty({ enum: VerifyAction, description: 'Trạng thái thẩm định duyệt hoặc từ chối' })
  @IsEnum(VerifyAction)
  @IsNotEmpty()
  status: VerifyAction = VerifyAction.VERIFIED;

  @ApiPropertyOptional({ description: 'Lý do từ chối nếu không hợp lệ' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  rejectionReason?: string;
}

export class UpdateCompanyStatusDto {
  @ApiProperty({ enum: CompanyVerificationStatus, description: 'Trạng thái hoạt động của doanh nghiệp' })
  @IsEnum(CompanyVerificationStatus)
  @IsNotEmpty()
  status: CompanyVerificationStatus = CompanyVerificationStatus.PENDING;
}

export class AdminCompanyQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Lọc theo trạng thái KYC: ALL, PENDING, VERIFIED, REJECTED, SUSPENDED' })
  @IsOptional()
  @IsString()
  status?: string;
}
