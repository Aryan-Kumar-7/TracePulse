import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient, ClickHouseClient } from '@clickhouse/client';

@Injectable()
export class ClickHouseService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ClickHouseService.name);
  private client: ClickHouseClient;

  constructor(private readonly configService: ConfigService) {}

  async onModuleInit() {
    const host = this.configService.get<string>('clickhouse.host', 'http://localhost:8123');
    const database = this.configService.get<string>('clickhouse.db', 'default');
    const username = this.configService.get<string>('clickhouse.user', 'default');
    const password = this.configService.get<string>('clickhouse.password', '');

    this.client = createClient({
      url: host,
      database,
      username,
      password,
      request_timeout: 10_000,
    });

    this.logger.log(`Initialized ClickHouse client targeting ${host} (db: ${database})`);
    await this.ensureSchema();
  }

  /**
   * Runs idempotent ClickHouse schema migrations so existing local Docker volumes
   * upgrade automatically without losing previously ingested spans.
   */
  async ensureSchema(): Promise<void> {
    if (!this.client) return;

    try {
      await this.client.command({
        query:
          "ALTER TABLE default.spans ADD COLUMN IF NOT EXISTS project_id LowCardinality(String) DEFAULT 'default'",
      });
      this.logger.log('Verified ClickHouse default.spans project_id column.');
    } catch (err: any) {
      this.logger.warn(
        `Could not verify ClickHouse schema migration on startup: ${err?.message || err}`,
      );
    }
  }

  async onModuleDestroy() {
    if (this.client) {
      await this.client.close();
      this.logger.log('ClickHouse client closed gracefully.');
    }
  }

  getClient(): ClickHouseClient {
    return this.client;
  }

  async ping(): Promise<boolean> {
    try {
      const res = await this.client.ping();
      return res.success;
    } catch {
      return false;
    }
  }
}
