import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsNotEmpty,
  IsString,
  ValidateNested,
  IsOptional,
} from 'class-validator';

export class ShippingAddressDto {
  @ApiProperty({ example: '123 Main St' })
  @IsNotEmpty()
  @IsString()
  street: string;

  @ApiProperty({ example: 'New York' })
  @IsNotEmpty()
  @IsString()
  city: string;

  @ApiProperty({ description: 'State or province.', example: 'NY' })
  @IsNotEmpty()
  @IsString()
  state: string;

  @ApiProperty({ description: 'Postal or ZIP code.', example: '10001' })
  @IsNotEmpty()
  @IsString()
  postalCode: string;

  @ApiProperty({ example: 'United States' })
  @IsNotEmpty()
  @IsString()
  country: string;

  @ApiProperty({
    description: 'Apartment, floor, delivery notes and the like.',
    required: false,
  })
  @IsOptional()
  @IsString()
  additionalInfo?: string;
}

export class CreateOrderDto {
  @ApiProperty({
    description:
      'Where to ship. The items come from your cart, which is emptied once the order is placed.',
    type: ShippingAddressDto,
  })
  @ValidateNested()
  @Type(() => ShippingAddressDto)
  shippingAddress: ShippingAddressDto;
}
