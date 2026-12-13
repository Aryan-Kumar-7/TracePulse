import { Global, Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { CryptoService } from './crypto.service';
import { ProjectAuthorizationService } from './project-authorization.service';
import { LlmClientService } from './llm-client.service';
import { RateLimitGuard } from './rate-limit.guard';

@Global()
@Module({
  imports: [PrismaModule],
  providers: [
    CryptoService,
    ProjectAuthorizationService,
    LlmClientService,
    RateLimitGuard,
  ],
  exports: [
    CryptoService,
    ProjectAuthorizationService,
    LlmClientService,
    RateLimitGuard,
  ],
})
export class CommonModule {}
