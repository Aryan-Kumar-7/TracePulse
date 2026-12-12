import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class GithubTokenDto {
  @IsString()
  @IsNotEmpty({ message: 'GitHub Personal Access Token is required.' })
  @MaxLength(500)
  token!: string;
}
