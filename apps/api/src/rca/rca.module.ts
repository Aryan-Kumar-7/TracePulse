import { Module } from '@nestjs/common';
import { ClickHouseModule } from '../clickhouse/clickhouse.module';
import { PrismaModule } from '../prisma/prisma.module';
import { GithubModule } from '../github/github.module';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { SpanTreeService } from './span-tree.service';
import { AiDiagnosisService } from './ai-diagnosis.service';
import { RcaService } from './rca.service';
import { IncidentChatService } from './incident-chat.service';
import { IncidentsController } from './incidents.controller';
import { TracesController } from './traces.controller';

@Module({
  imports: [
    ClickHouseModule,
    PrismaModule,
    GithubModule,
    AuthModule,
    NotificationsModule,
  ],
  controllers: [IncidentsController, TracesController],
  providers: [SpanTreeService, AiDiagnosisService, RcaService, IncidentChatService],
  exports: [SpanTreeService, AiDiagnosisService, RcaService, IncidentChatService],
})
export class RcaModule {}
