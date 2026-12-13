import { IsNotEmpty, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class CreateProjectDto {
  @IsString()
  @IsNotEmpty({ message: 'Project name is required.' })
  @MinLength(2, { message: 'Project name must be at least 2 characters.' })
  @MaxLength(50, { message: 'Project name cannot exceed 50 characters.' })
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(60, { message: 'Slug cannot exceed 60 characters.' })
  @Matches(/^[a-z0-9-]+$/, {
    message: 'Slug must contain only lowercase alphanumeric characters and hyphens.',
  })
  slug?: string;
}
