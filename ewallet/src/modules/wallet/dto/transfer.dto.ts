import { ApiProperty } from '@nestjs/swagger';
import { IsNumber, IsString, IsOptional, Min, Max, IsEmail } from 'class-validator';

export class TransferDto {
  @ApiProperty({ example: 'recipient@example.com', description: 'Recipient email or wallet ID' })
  @IsString()
  recipient: string;

  @ApiProperty({ example: 200.00, minimum: 1 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(10000)
  amount: number;

  @ApiProperty({ example: 'USD', required: false })
  @IsOptional()
  @IsString()
  currency?: string;

  @ApiProperty({ example: 'Rent payment', required: false })
  @IsOptional()
  @IsString()
  note?: string;
}
