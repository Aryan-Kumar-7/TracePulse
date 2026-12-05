import { IsIn, IsNotEmpty } from 'class-validator';

export class UpdateRoleDto {
  @IsNotEmpty()
  @IsIn(['ADMIN', 'MEMBER', 'VIEWER'], {
    message: 'Role must be ADMIN, MEMBER, or VIEWER.',
  })
  role!: 'ADMIN' | 'MEMBER' | 'VIEWER';
}
