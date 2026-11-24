import { ApiProperty } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsString,
  IsPositive,
  IsNumber,
  Min,
} from 'class-validator';

export class AddToCartDto {
  @ApiProperty({
    description: 'MongoDB ObjectId of the product.',
    example: '507f1f77bcf86cd799439011',
  })
  @IsNotEmpty()
  @IsString()
  productId: string;

  @ApiProperty({
    description:
      "Added to the quantity already in the cart, if the product is there. The total may not exceed the product's stock.",
    example: 2,
    minimum: 1,
  })
  @IsNotEmpty()
  @IsNumber()
  @IsPositive()
  @Min(1)
  quantity: number;
}
