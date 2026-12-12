import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import configuration from './config/configuration';
import { CommonModule } from './common/common.module';
import { RedisModule } from './redis/redis.module';
import { ClickHouseModule } from './clickhouse/clickhouse.module';
import { PrismaModule } from './prisma/prisma.module';
import { IngestionModule } from './ingestion/ingestion.module';
import { HealthModule } from './health/health.module';
import { ConsumerModule } from './consumer/consumer.module';
import { AnomalyModule } from './anomaly/anomaly.module';
import { RcaModule } from './rca/rca.module';
import { GithubModule } from './github/github.module';
import { AuthModule } from './auth/auth.module';
import { ProjectsModule } from './projects/projects.module';
import { UsersModule } from './users/users.module';
import { NotificationsModule } from './notifications/notifications.module';
import { SlackModule } from './slack/slack.module';
import { TopologyModule } from './topology/topology.module';
import { DeploymentsModule } from './deployments/deployments.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
      envFilePath: ['.env', '../../.env'],
    }),
    RedisModule,
    ClickHouseModule,
    PrismaModule,
    CommonModule,
    AuthModule,
    ProjectsModule,
    UsersModule,
    IngestionModule,
    HealthModule,
    ConsumerModule,
    AnomalyModule,
    RcaModule,
    GithubModule,
    NotificationsModule,
    SlackModule,
    TopologyModule,
    DeploymentsModule,
  ],
})
export class AppModule {}
