import {
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { AlertSeverity } from '@prisma/client';

export class CreateSlackChannelDto {
  @IsString()
  @IsNotEmpty({ message: 'projectId is required.' })
  @MaxLength(120)
  projectId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80, { message: 'Channel name cannot exceed 80 characters.' })
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  slackChannelId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  slackChannelName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2048)
  webhookUrl?: string;

  @IsOptional()
  @IsBoolean()
  isEnabled?: boolean;

  @IsOptional()
  @IsEnum(AlertSeverity)
  minSeverity?: AlertSeverity;

  @IsOptional()
  @IsBoolean()
  alertOnOpen?: boolean;

  @IsOptional()
  @IsBoolean()
  alertOnResolve?: boolean;
}
