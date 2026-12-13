import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { UsersService } from './users.service';
import { UpdateRoleDto } from './dto/update-role.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { InviteUserDto } from './dto/invite-user.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { CurrentUser } from '../auth/current-user.decorator';

@Controller('v1/users')
@UseGuards(JwtAuthGuard, RolesGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  /**
   * Lists all users in the workspace (ADMIN only).
   */
  @Get()
  @Roles('ADMIN')
  async listUsers() {
    return this.usersService.listUsers();
  }

  /**
   * Gets current user profile with project details.
   */
  @Get('me')
  async getMyProfile(@CurrentUser() user: any) {
    return this.usersService.getUserById(user.id);
  }

  /**
   * Updates current user's profile (name, avatarUrl).
   */
  @Patch('me')
  async updateMyProfile(
    @CurrentUser() user: any,
    @Body() dto: UpdateProfileDto,
  ) {
    return this.usersService.updateProfile(user.id, dto);
  }

  /**
   * Updates a user's role (ADMIN, MEMBER, VIEWER). Restricted to ADMINs.
   */
  @Patch(':id/role')
  @Roles('ADMIN')
  async updateUserRole(
    @CurrentUser() user: any,
    @Param('id') targetUserId: string,
    @Body() dto: UpdateRoleDto,
  ) {
    return this.usersService.updateRole(targetUserId, dto, user.id);
  }

  /**
   * Invites a new user to the workspace. Restricted to ADMINs.
   */
  @Post('invite')
  @Roles('ADMIN')
  @HttpCode(HttpStatus.CREATED)
  async inviteUser(
    @CurrentUser() user: any,
    @Body() dto: InviteUserDto,
  ) {
    return this.usersService.inviteUser(dto, user.id);
  }
}
