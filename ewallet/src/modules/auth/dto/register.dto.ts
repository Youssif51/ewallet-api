import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, MinLength, Matches, IsPhoneNumber } from 'class-validator';

export class RegisterDto {
  @ApiProperty({ example: 'Youssef Ahmed' })
  @IsString()
  @MinLength(2)
  name: string;

  @ApiProperty({ example: 'youssef@example.com' })
  @IsEmail()
  email: string;

  @ApiProperty({ example: '+201012345678' })
  @IsString()
  phone: string;

  @ApiProperty({ example: 'SecurePass@123', minLength: 8 })
  @IsString()
  @MinLength(8)
  @Matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])/, {
    message: 'Password must contain uppercase, lowercase, number, and special character',
  })
  password: string;
}
