import {
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { AlertSeverity } from '@prisma/client';

export class UpdateSlackChannelDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'Channel name cannot be empty.' })
  @MaxLength(80, { message: 'Channel name cannot exceed 80 characters.' })
  name?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'slackChannelId cannot be empty.' })
  slackChannelId?: string;

  @IsOptional()
  @IsString()
  slackChannelName?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'Slack webhook URL cannot be empty.' })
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
