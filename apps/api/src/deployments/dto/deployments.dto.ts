import { DeployProvider, DeployStatus } from '@prisma/client';
import {
  IsBoolean,
  IsEnum,
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateDeployConnectionDto {
  @IsString()
  projectId!: string;

  @IsEnum(DeployProvider)
  provider!: DeployProvider;

  @IsString()
  @MinLength(1)
  @MaxLength(80)
  displayName!: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  externalServiceId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  apiToken?: string;

  @IsOptional()
  @IsBoolean()
  isEnabled?: boolean;
}

export class UpdateDeployConnectionDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  displayName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  externalServiceId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  apiToken?: string | null;

  @IsOptional()
  @IsBoolean()
  isEnabled?: boolean;
}

export class IngestDeploymentDto {
  @IsOptional()
  @IsEnum(DeployProvider)
  provider?: DeployProvider;

  @IsString()
  @MinLength(1)
  @MaxLength(160)
  externalDeployId!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  serviceName!: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  environment?: string;

  @IsOptional()
  @IsEnum(DeployStatus)
  status?: DeployStatus;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  commitSha?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  commitMessage?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  commitAuthor?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  branch?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  @IsUrl(
    { protocols: ['http', 'https'], require_protocol: true },
    { message: 'deployUrl must be a valid http:// or https:// URL.' },
  )
  deployUrl?: string;

  @IsOptional()
  @IsString()
  deployedAt?: string;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;
}
