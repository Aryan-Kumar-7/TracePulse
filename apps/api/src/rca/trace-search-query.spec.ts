import { describe, it, expect } from 'vitest';
import {
  buildClickHouseProjectScopeSql,
  buildTraceSearchQueries,
  parseTraceSearchQuery,
  tokenizeSearchQuery,
} from './trace-search-query';

describe('Trace Search Query Parser & Parameterized SQL Builder', () => {
  describe('tokenizeSearchQuery', () => {
    it('respects quoted phrases and key:"quoted values"', () => {
      const tokens = tokenizeSearchQuery(
        'status:ERROR service:"api gateway" "Lock wait timeout" route:/v1/checkout',
      );
      expect(tokens).toEqual([
        'status:ERROR',
        'service:api gateway',
        'Lock wait timeout',
        'route:/v1/checkout',
      ]);
    });
  });

  describe('parseTraceSearchQuery', () => {
    it('parses status, service, duration, route, traceId, and free-text terms', () => {
      const parsed = parseTraceSearchQuery(
        'status:error service:payment-service duration:>1000ms duration:<=2.5s route:/api/checkout "timeout exceeded" a1b2c3d4e5f60718293a4b5c6d7e8f90',
      );

      expect(parsed.statuses).toEqual(['ERROR']);
      expect(parsed.services).toEqual(['payment-service']);
      expect(parsed.durations).toEqual([
        { operator: '>', ms: 1000 },
        { operator: '<=', ms: 2500 },
      ]);
      expect(parsed.routes).toEqual(['/api/checkout']);
      expect(parsed.traceIds).toEqual(['a1b2c3d4-e5f6-0718-293a-4b5c6d7e8f90']);
      expect(parsed.textTerms).toEqual(['timeout exceeded']);
    });

    it('treats unknown status values as free-text rather than status filter', () => {
      const parsed = parseTraceSearchQuery('status:PENDING');
      expect(parsed.statuses).toEqual([]);
      expect(parsed.textTerms).toEqual(['status:PENDING']);
    });
  });

  describe('buildClickHouseProjectScopeSql', () => {
    it('returns impossible predicate when projectIds is empty', () => {
      const params: Record<string, unknown> = {};
      const sql = buildClickHouseProjectScopeSql(
        { projectIds: [], includeLegacyDefault: false },
        params,
      );
      expect(sql).toBe('AND 1 = 0');
      expect(params).toEqual({});
    });

    it('enforces strict project_id isolation for single non-default project', () => {
      const params: Record<string, unknown> = {};
      const sql = buildClickHouseProjectScopeSql(
        { projectIds: ['proj-tenant-2'], includeLegacyDefault: false },
        params,
        'test',
      );
      expect(sql).toContain('project_id = {testProjectId:String}');
      expect(sql).not.toContain("'default', {testProjectId:String}");
      expect(params.testProjectId).toBe('proj-tenant-2');
    });

    it('safely includes untagged legacy default spans only when includeLegacyDefault is true', () => {
      const params: Record<string, unknown> = {};
      const sql = buildClickHouseProjectScopeSql(
        { projectIds: ['proj-core'], includeLegacyDefault: true },
        params,
        'test',
      );
      expect(sql).toContain("attributes['project.id'] IN ('', 'default', {testProjectId:String})");
      expect(params.testProjectId).toBe('proj-core');
    });
  });

  describe('buildTraceSearchQueries', () => {
    it('parameterizes all user-supplied filter values to prevent SQL injection', () => {
      const injectionPayload =
        `service:pay'; DROP TABLE default.spans; -- route:"/v1/x' OR '1'='1" "bad\\'input"`;

      const built = buildTraceSearchQueries(
        { projectIds: ['proj-1'], includeLegacyDefault: false },
        {
          q: injectionPayload,
          status: 'ERROR',
          minDurationMs: 500,
          minutes: 10080,
          limit: 50,
          offset: 20,
        },
      );

      // Raw injection strings must never appear inside SQL query text
      expect(built.searchQuery).not.toContain('DROP TABLE');
      expect(built.searchQuery).not.toContain("OR '1'='1");
      expect(built.searchQuery).not.toContain('bad\\');
      expect(built.servicesQuery).not.toContain('DROP TABLE');

      // Values must be safely bound in queryParams
      const boundValues = Object.values(built.queryParams);
      expect(boundValues).toContain("pay';");
      expect(boundValues).toContain("/v1/x' OR '1'='1");
      expect(boundValues).toContain('ERROR');
      expect(boundValues).toContain(500);
      expect(built.queryParams.minutes).toBe(10080);
      expect(built.queryParams.limitPlusOne).toBe(51);
      expect(built.queryParams.offset).toBe(20);
      expect(built.queryParams.searchProjectId).toBe('proj-1');
    });

    it('clamps limit, offset, and minutes bounds safely', () => {
      const built = buildTraceSearchQueries(
        { projectIds: ['proj-1'], includeLegacyDefault: false },
        {
          minutes: 999999,
          limit: 500,
          offset: -10,
        },
      );

      expect(built.minutes).toBe(10080);
      expect(built.limit).toBe(100);
      expect(built.offset).toBe(0);
      expect(built.queryParams.limitPlusOne).toBe(101);
    });
  });
});
