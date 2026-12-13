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
   * Runs idempotent ClickHouse schema initialization and migrations matching
   * `docker/clickhouse/init-db.sql` so both fresh and existing Docker volumes
   * have the exact required `default.spans` schema without losing ingested spans.
   */
  async ensureSchema(): Promise<void> {
    if (!this.client) return;

    const configuredDb = this.configService.get<string>('clickhouse.db', 'default');
    const safeDb = /^[a-zA-Z0-9_]+$/.test(configuredDb) ? configuredDb : 'default';

    try {
      await this.client.command({
        query: `CREATE DATABASE IF NOT EXISTS ${safeDb}`,
      });

      await this.client.command({
        query: `
          CREATE TABLE IF NOT EXISTS ${safeDb}.spans (
            project_id LowCardinality(String) DEFAULT 'default',
            trace_id UUID,
            span_id String,
            parent_span_id String,
            service_name LowCardinality(String),
            name LowCardinality(String),
            kind LowCardinality(String),
            start_time DateTime64(6, 'UTC'),
            end_time DateTime64(6, 'UTC'),
            duration_ms Float64,
            status_code LowCardinality(String),
            status_message String,
            attributes Map(String, String),
            events_nested Nested(
              time DateTime64(6, 'UTC'),
              name String,
              attributes Map(String, String)
            )
          ) ENGINE = MergeTree()
          PARTITION BY toYYYYMM(start_time)
          ORDER BY (project_id, service_name, status_code, start_time, trace_id)
        `,
      });

      await this.client.command({
        query: `ALTER TABLE ${safeDb}.spans ADD COLUMN IF NOT EXISTS project_id LowCardinality(String) DEFAULT 'default'`,
      });
      this.logger.log(`Verified ClickHouse ${safeDb}.spans schema and project_id column.`);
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
