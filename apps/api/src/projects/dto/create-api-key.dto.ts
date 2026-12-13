import { IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class CreateApiKeyDto {
  @IsString()
  @IsNotEmpty({ message: 'API key name is required.' })
  @MaxLength(80, { message: 'API key name cannot exceed 80 characters.' })
  name!: string;

  @IsOptional()
  @IsInt()
  @Min(10)
  @Max(100000)
  rateLimit?: number;
}
