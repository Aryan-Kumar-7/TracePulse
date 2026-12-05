import { IsInt, IsNotEmpty, IsOptional, IsString, Max, Min } from 'class-validator';

export class CreateApiKeyDto {
  @IsString()
  @IsNotEmpty({ message: 'API key name is required.' })
  name!: string;

  @IsOptional()
  @IsInt()
  @Min(10)
  @Max(100000)
  rateLimit?: number;
}
