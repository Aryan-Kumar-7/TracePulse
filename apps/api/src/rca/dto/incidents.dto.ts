import { IncidentStatus } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsEnum, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { MAX_CHAT_MESSAGE_LENGTH } from '../incident-chat.service';

export class UpdateIncidentStatusDto {
  @IsEnum(IncidentStatus)
  status!: IncidentStatus;
}

export class SendChatMessageDto {
  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsNotEmpty({ message: 'Message cannot be empty.' })
  @MaxLength(MAX_CHAT_MESSAGE_LENGTH, {
    message: `Message cannot exceed ${MAX_CHAT_MESSAGE_LENGTH} characters.`,
  })
  message!: string;
}
