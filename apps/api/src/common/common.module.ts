import { Global, Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { CryptoService } from './crypto.service';
import { ProjectAuthorizationService } from './project-authorization.service';
import { LlmClientService } from './llm-client.service';

@Global()
@Module({
  imports: [PrismaModule],
  providers: [CryptoService, ProjectAuthorizationService, LlmClientService],
  exports: [CryptoService, ProjectAuthorizationService, LlmClientService],
})
export class CommonModule {}
