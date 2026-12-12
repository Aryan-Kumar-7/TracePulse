import { Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

export class InstallCallbackDto {
  @Type(() => Number)
  @IsInt({ message: 'A valid numerical installationId is required.' })
  @Min(1, { message: 'A valid numerical installationId is required.' })
  installationId!: number;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  projectId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  state?: string;
}

export class LinkRepoDto {
  @IsString()
  @IsNotEmpty({ message: 'projectId, repoOwner, and repoName are required.' })
  @MaxLength(120)
  projectId!: string;

  @IsString()
  @IsNotEmpty({ message: 'projectId, repoOwner, and repoName are required.' })
  @MaxLength(120)
  repoOwner!: string;

  @IsString()
  @IsNotEmpty({ message: 'projectId, repoOwner, and repoName are required.' })
  @MaxLength(120)
  repoName!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  defaultBranch?: string;
}

export class DisconnectRepoDto {
  @IsString()
  @IsNotEmpty({ message: 'projectId is required.' })
  @MaxLength(120)
  projectId!: string;
}
