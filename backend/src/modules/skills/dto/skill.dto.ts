import { IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength, IsIn } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateSkillDto {
  @ApiProperty({ description: 'Tên kỹ năng (Skill name)', maxLength: 100 })
  @IsNotEmpty()
  @IsString()
  @MaxLength(100)
  name!: string;

  @ApiProperty({ description: 'ID danh mục kỹ năng (UUID)' })
  @IsNotEmpty()
  @IsUUID()
  categoryId!: string;
}

export class UpdateSkillDto {
  @ApiPropertyOptional({ description: 'Tên kỹ năng mới', maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  name?: string;

  @ApiPropertyOptional({ description: 'ID danh mục mới (UUID)' })
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional({ description: 'Phân loại kỹ năng', enum: ['HARD', 'SOFT'] })
  @IsOptional()
  @IsIn(['HARD', 'SOFT'])
  type?: 'HARD' | 'SOFT';
}

export class AddSkillAliasDto {
  @ApiProperty({ description: 'Tên định danh khác / bí danh của kỹ năng', maxLength: 100 })
  @IsNotEmpty()
  @IsString()
  @MaxLength(100)
  aliasName!: string;
}

export class MapUnrecognizedSkillDto {
  @ApiProperty({ description: 'ID của kỹ năng chuẩn mục tiêu (UUID)' })
  @IsNotEmpty()
  @IsUUID()
  targetSkillId!: string;
}

export class ApproveUnrecognizedSkillDto {
  @ApiProperty({ description: 'ID danh mục để phân loại kỹ năng mới (UUID)' })
  @IsNotEmpty()
  @IsUUID()
  categoryId!: string;
}
