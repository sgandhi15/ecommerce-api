import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsNumber, IsString } from 'class-validator';

export class UpdateProductDto {
  @ApiProperty({
    example: 'Product 1',
  })
  @IsString()
  @IsNotEmpty()
  name?: string;

  @ApiProperty({
    example: 'Product 1 description',
  })
  @IsString()
  @IsNotEmpty()
  description?: string;

  @ApiProperty({
    example: 100,
  })
  @IsNumber()
  @IsNotEmpty()
  price?: number;

  @ApiProperty({
    description:
      'Units available. Adding more than this to a cart, or ordering it, is refused.',
    example: 100,
  })
  @IsNumber()
  @IsNotEmpty()
  stock?: number;

  @ApiProperty({
    example: 'Product 1 image',
  })
  @IsString()
  @IsNotEmpty()
  image?: string;
}
