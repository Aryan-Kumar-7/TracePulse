import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class DisconnectSlackDto {
  @IsString()
  @IsNotEmpty({ message: 'projectId is required.' })
  @MaxLength(120)
  projectId!: string;
}
