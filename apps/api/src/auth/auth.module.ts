import { Module } from '@nestjs/common';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { JwtAuthGuard } from './jwt-auth.guard';
import { RolesGuard } from './roles.guard';
import { TokenService } from './token.service';
import { ProjectProvisioningService } from './project-provisioning.service';
import { PasswordAuthService } from './password-auth.service';
import { GithubOAuthService } from './github-oauth.service';
import { PrismaModule } from '../prisma/prisma.module';

@Module({
  imports: [PrismaModule],
  controllers: [AuthController],
  providers: [
    TokenService,
    ProjectProvisioningService,
    PasswordAuthService,
    GithubOAuthService,
    AuthService,
    JwtAuthGuard,
    RolesGuard,
  ],
  exports: [
    TokenService,
    ProjectProvisioningService,
    PasswordAuthService,
    GithubOAuthService,
    AuthService,
    JwtAuthGuard,
    RolesGuard,
  ],
})
export class AuthModule {}
