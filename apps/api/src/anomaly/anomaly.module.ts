import { Module } from '@nestjs/common';
import { ClickHouseModule } from '../clickhouse/clickhouse.module';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';
import { RcaModule } from '../rca/rca.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { AnomalyDetectorService } from './anomaly-detector.service';
import { AnomalyController } from './anomaly.controller';

@Module({
  imports: [ClickHouseModule, PrismaModule, AuthModule, RcaModule, NotificationsModule],
  controllers: [AnomalyController],
  providers: [AnomalyDetectorService],
  exports: [AnomalyDetectorService],
})
export class AnomalyModule {}
