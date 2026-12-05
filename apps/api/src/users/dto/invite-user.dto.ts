import { IsEmail, IsIn, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class InviteUserDto {
  @IsEmail({}, { message: 'A valid email address is required.' })
  email!: string;

  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsIn(['ADMIN', 'MEMBER', 'VIEWER'], {
    message: 'Role must be ADMIN, MEMBER, or VIEWER.',
  })
  role?: 'ADMIN' | 'MEMBER' | 'VIEWER';
}
