import { IsOptional, IsString, MaxLength } from 'class-validator';

export class MarkAllReadDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  projectId?: string;
}
