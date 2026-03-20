import { ApiProperty } from '@nestjs/swagger';
import { IsNumber, IsString, IsOptional, Min, Max } from 'class-validator';

export class DepositDto {
  @ApiProperty({ example: 100.00, minimum: 1, maximum: 50000 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(50000)
  amount: number;

  @ApiProperty({ example: 'USD', required: false })
  @IsOptional()
  @IsString()
  currency?: string;

  @ApiProperty({ example: 'Bank transfer', required: false })
  @IsOptional()
  @IsString()
  note?: string;
}
