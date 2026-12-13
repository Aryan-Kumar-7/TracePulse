import { Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';

const GITHUB_SLUG_REGEX = /^[a-zA-Z0-9._-]+$/;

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
  @MaxLength(256)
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
  @Matches(GITHUB_SLUG_REGEX, {
    message: 'repoOwner may only contain alphanumeric characters, dots, underscores, and hyphens.',
  })
  repoOwner!: string;

  @IsString()
  @IsNotEmpty({ message: 'projectId, repoOwner, and repoName are required.' })
  @MaxLength(120)
  @Matches(GITHUB_SLUG_REGEX, {
    message: 'repoName may only contain alphanumeric characters, dots, underscores, and hyphens.',
  })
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
