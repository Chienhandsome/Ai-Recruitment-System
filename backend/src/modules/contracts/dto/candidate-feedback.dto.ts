import { IsDefined, IsInt, IsNotEmpty, IsString, Min, MinLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class ContractVersionDto {
  @ApiProperty({ minimum: 1 })
  @IsDefined()
  @IsInt()
  @Min(1)
  expectedVersion!: number;
}

export class CandidateFeedbackDto extends ContractVersionDto {
  @ApiProperty({ description: 'Detailed note or request for contract revisions' })
  @IsString()
  @IsNotEmpty()
  @MinLength(3)
  note!: string;
}
