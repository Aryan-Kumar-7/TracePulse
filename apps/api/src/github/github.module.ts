import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';
import { GithubService } from './github.service';
import { GithubAppService } from './github-app.service';
import { GithubIntegrationsController } from './github-integrations.controller';

@Module({
  imports: [ConfigModule, PrismaModule, AuthModule],
  controllers: [GithubIntegrationsController],
  providers: [GithubService, GithubAppService],
  exports: [GithubService, GithubAppService],
})
export class GithubModule {}
