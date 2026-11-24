import { ApiProperty } from '@nestjs/swagger';
import { UserRole } from '../schemas/user.schema';
import {
  IsOptional,
  MinLength,
  MaxLength,
  IsEmail,
  IsString,
  Matches,
  IsEnum,
} from 'class-validator';

export class UpdateUserDto {
  @ApiProperty({
    minLength: 3,
    maxLength: 20,
    required: false,
  })
  @IsString()
  @IsOptional()
  @MinLength(3)
  @MaxLength(20)
  name?: string;

  @ApiProperty({
    description: 'Must not belong to another user (409 Conflict otherwise).',
    format: 'email',
    required: false,
  })
  @IsEmail()
  @IsOptional()
  email?: string;

  @ApiProperty({
    description:
      'Needs an uppercase letter, a lowercase letter, a digit and one of @$!%*?&. Stored as a bcrypt hash.',
    minLength: 8,
    maxLength: 20,
    format: 'password',
    required: false,
  })
  @IsString()
  @IsOptional()
  @MinLength(8)
  @MaxLength(20)
  @Matches(
    /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,20}$/,
    {
      message:
        'Password must contain at least one uppercase letter, one lowercase letter, one number, and one special character',
    },
  )
  password?: string;

  @ApiProperty({
    description: 'Admins can create, update and delete products.',
    enum: UserRole,
    required: false,
  })
  @IsOptional()
  @IsEnum(UserRole, {
    message: 'Role must be either "user" or "admin"',
  })
  role?: UserRole;
}
