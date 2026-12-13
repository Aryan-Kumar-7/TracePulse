export interface ParsedDurationFilter {
  operator: '>' | '>=' | '<' | '<=';
  ms: number;
}

export interface ParsedTraceSearchQuery {
  statuses: string[];
  services: string[];
  durations: ParsedDurationFilter[];
  routes: string[];
  traceIds: string[];
  textTerms: string[];
}

export interface TraceSearchFilterInput {
  q?: string;
  status?: string;
  service?: string;
  minDurationMs?: number;
  maxDurationMs?: number;
  minutes?: number;
  limit?: number;
  offset?: number;
}

export interface ClickHouseProjectScope {
  projectIds: string[];
  includeLegacyDefault: boolean;
}

export interface BuiltTraceSearchSql {
  searchQuery: string;
  servicesQuery: string;
  queryParams: Record<string, unknown>;
  limit: number;
  offset: number;
  minutes: number;
  parsed: ParsedTraceSearchQuery;
}

const UUID_OR_HEX32_REGEX =
  /^(?:[0-9a-fA-F]{32}|[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$/;

const DURATION_REGEX = /^(>=|<=|>|<)?\s*(\d+(?:\.\d+)?)\s*(ms|s)?$/i;

/**
 * Normalizes a 32-char hex or hyphenated UUID string into lowercase RFC 4122 UUID.
 */
export function normalizeSearchTraceIdToUuid(id: string): string {
  const clean = id.replace(/[^a-fA-F0-9]/g, '').padEnd(32, '0').slice(0, 32);
  return `${clean.slice(0, 8)}-${clean.slice(8, 12)}-${clean.slice(12, 16)}-${clean.slice(16, 20)}-${clean.slice(20, 32)}`.toLowerCase();
}

/**
 * Tokenizes a search string while respecting single/double quoted phrases and key:"quoted value" tokens.
 */
export function tokenizeSearchQuery(raw: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quoteChar: '"' | "'" | null = null;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];

    if (quoteChar) {
      if (ch === quoteChar) {
        quoteChar = null;
      } else {
        current += ch;
      }
      continue;
    }

    if (
      (ch === '"' || ch === "'") &&
      (current.length === 0 || current.endsWith(':'))
    ) {
      quoteChar = ch;
      continue;
    }

    if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
      continue;
    }

    current += ch;
  }

  if (current.length > 0) {
    tokens.push(current);
  }

  return tokens;
}

/**
 * Parses a Datadog/GitHub-style trace search query into structured filter predicates.
 * Supports:
 * - status:ERROR | status:OK | status:UNSET
 * - service:payment-service
 * - duration:>1000ms | duration:>=500ms | duration:<500ms | duration:<=2s
 * - route:/api/checkout
 * - trace:<uuid-or-32hex> or bare UUID/32-hex
 * - free-text terms across trace_id, span name, service, status_message, and attributes
 */
export function parseTraceSearchQuery(q?: string): ParsedTraceSearchQuery {
  const parsed: ParsedTraceSearchQuery = {
    statuses: [],
    services: [],
    durations: [],
    routes: [],
    traceIds: [],
    textTerms: [],
  };

  if (!q || !q.trim()) {
    return parsed;
  }

  const tokens = tokenizeSearchQuery(q.trim());

  for (const token of tokens) {
    const colonIdx = token.indexOf(':');
    if (colonIdx > 0) {
      const key = token.slice(0, colonIdx).toLowerCase();
      const value = token.slice(colonIdx + 1).trim();

      if (value) {
        if (key === 'status') {
          const normalizedStatus = value.toUpperCase();
          if (['ERROR', 'OK', 'UNSET'].includes(normalizedStatus)) {
            parsed.statuses.push(normalizedStatus);
            continue;
          }
        }

        if (key === 'service' || key === 'svc') {
          parsed.services.push(value);
          continue;
        }

        if (key === 'duration' || key === 'latency') {
          const match = value.match(DURATION_REGEX);
          if (match) {
            const rawOp = (match[1] || '>=') as '>' | '>=' | '<' | '<=';
            const numericVal = parseFloat(match[2]);
            const unit = (match[3] || 'ms').toLowerCase();
            if (Number.isFinite(numericVal) && numericVal >= 0) {
              const ms = unit === 's' ? numericVal * 1000 : numericVal;
              parsed.durations.push({ operator: rawOp, ms });
              continue;
            }
          }
        }

        if (key === 'route' || key === 'path' || key === 'endpoint') {
          parsed.routes.push(value);
          continue;
        }

        if (key === 'trace' || key === 'traceid' || key === 'trace_id') {
          if (UUID_OR_HEX32_REGEX.test(value)) {
            parsed.traceIds.push(normalizeSearchTraceIdToUuid(value));
          } else {
            parsed.textTerms.push(value);
          }
          continue;
        }
      }
    }

    if (UUID_OR_HEX32_REGEX.test(token)) {
      parsed.traceIds.push(normalizeSearchTraceIdToUuid(token));
    } else {
      parsed.textTerms.push(token);
    }
  }

  return parsed;
}

/**
 * Builds a strictly parameterized ClickHouse SQL filter fragment for project isolation.
 * Handles pre-migration rows (project_id = 'default') safely by inspecting attributes['project.id']
 * so another tenant's pre-migration spans are never leaked to the default project.
 */
export function buildClickHouseProjectScopeSql(
  scope: ClickHouseProjectScope,
  queryParams: Record<string, unknown>,
  paramPrefix = 'scope',
): string {
  const uniqueIds = Array.from(
    new Set(scope.projectIds.map((id) => id.trim()).filter(Boolean)),
  );

  if (uniqueIds.length === 0) {
    return 'AND 1 = 0';
  }

  if (uniqueIds.length === 1) {
    const paramName = `${paramPrefix}ProjectId`;
    queryParams[paramName] = uniqueIds[0];

    if (scope.includeLegacyDefault) {
      return `AND (project_id = {${paramName}:String} OR (project_id IN ('default', '') AND attributes['project.id'] IN ('', 'default', {${paramName}:String})))`;
    }

    return `AND (project_id = {${paramName}:String} OR (project_id IN ('default', '') AND attributes['project.id'] = {${paramName}:String}))`;
  }

  const paramName = `${paramPrefix}ProjectIds`;
  queryParams[paramName] = uniqueIds;

  if (scope.includeLegacyDefault) {
    return `AND (has({${paramName}:Array(String)}, project_id) OR (project_id IN ('default', '') AND (attributes['project.id'] IN ('', 'default') OR has({${paramName}:Array(String)}, attributes['project.id']))))`;
  }

  return `AND (has({${paramName}:Array(String)}, project_id) OR (project_id IN ('default', '') AND has({${paramName}:Array(String)}, attributes['project.id'])))`;
}

/**
 * Builds fully parameterized ClickHouse SQL queries for trace search and service facet listing.
 * Zero user values are interpolated into SQL strings; every filter uses ClickHouse {param:Type} bindings.
 */
export function buildTraceSearchQueries(
  scope: ClickHouseProjectScope,
  input: TraceSearchFilterInput,
): BuiltTraceSearchSql {
  const minutes = Math.min(Math.max(Math.floor(input.minutes ?? 60) || 60, 1), 10080);
  const limit = Math.min(Math.max(Math.floor(input.limit ?? 25) || 25, 1), 100);
  const offset = Math.min(Math.max(Math.floor(input.offset ?? 0) || 0, 0), 100_000);

  const parsed = parseTraceSearchQuery(input.q);
  const queryParams: Record<string, unknown> = {
    minutes,
    limitPlusOne: limit + 1,
    offset,
  };

  let paramIndex = 0;
  const bind = (value: unknown, type: 'String' | 'Float64' | 'UUID' | 'Array(String)'): string => {
    const name = `p${paramIndex++}`;
    queryParams[name] = value;
    return `{${name}:${type}}`;
  };

  const projectFilterSql = buildClickHouseProjectScopeSql(scope, queryParams, 'search');
  const spanPredicates: string[] = [];

  // Merge explicit status param + DSL status tokens
  const statuses = [...parsed.statuses];
  if (input.status && input.status.trim()) {
    const normalized = input.status.trim().toUpperCase();
    if (['ERROR', 'OK', 'UNSET'].includes(normalized) && !statuses.includes(normalized)) {
      statuses.push(normalized);
    }
  }
  if (statuses.length === 1) {
    spanPredicates.push(`status_code = ${bind(statuses[0], 'String')}`);
  } else if (statuses.length > 1) {
    spanPredicates.push(`has(${bind(statuses, 'Array(String)')}, status_code)`);
  }

  // Merge explicit service param + DSL service tokens
  const services = [...parsed.services];
  if (input.service && input.service.trim()) {
    const trimmed = input.service.trim();
    if (!services.includes(trimmed)) {
      services.push(trimmed);
    }
  }
  if (services.length === 1) {
    spanPredicates.push(`service_name = ${bind(services[0], 'String')}`);
  } else if (services.length > 1) {
    spanPredicates.push(`has(${bind(services, 'Array(String)')}, service_name)`);
  }

  // Merge explicit duration bounds + DSL duration filters
  const durations = [...parsed.durations];
  if (
    input.minDurationMs !== undefined &&
    Number.isFinite(input.minDurationMs) &&
    input.minDurationMs >= 0
  ) {
    durations.push({ operator: '>=', ms: input.minDurationMs });
  }
  if (
    input.maxDurationMs !== undefined &&
    Number.isFinite(input.maxDurationMs) &&
    input.maxDurationMs >= 0
  ) {
    durations.push({ operator: '<=', ms: input.maxDurationMs });
  }
  for (const dur of durations) {
    // Allowlisted operator switch (never raw interpolation)
    let op: string;
    switch (dur.operator) {
      case '>':
        op = '>';
        break;
      case '>=':
        op = '>=';
        break;
      case '<':
        op = '<';
        break;
      case '<=':
        op = '<=';
        break;
      default:
        op = '>=';
    }
    spanPredicates.push(`duration_ms ${op} ${bind(dur.ms, 'Float64')}`);
  }

  // Route / endpoint predicates
  for (const route of parsed.routes) {
    const routeParam = bind(route, 'String');
    spanPredicates.push(`(
      positionCaseInsensitive(attributes['http.route'], ${routeParam}) > 0
      OR positionCaseInsensitive(attributes['url.path'], ${routeParam}) > 0
      OR positionCaseInsensitive(attributes['http.target'], ${routeParam}) > 0
      OR positionCaseInsensitive(attributes['http.url'], ${routeParam}) > 0
      OR positionCaseInsensitive(name, ${routeParam}) > 0
    )`);
  }

  // Exact trace ID predicates
  if (parsed.traceIds.length === 1) {
    spanPredicates.push(`trace_id = ${bind(parsed.traceIds[0], 'UUID')}`);
  } else if (parsed.traceIds.length > 1) {
    const traceChecks = parsed.traceIds.map((id) => `trace_id = ${bind(id, 'UUID')}`);
    spanPredicates.push(`(${traceChecks.join(' OR ')})`);
  }

  // Free-text predicates across trace_id, span name, service_name, status_message, and attributes values
  for (const term of parsed.textTerms) {
    const termParam = bind(term, 'String');
    spanPredicates.push(`(
      positionCaseInsensitive(toString(trace_id), ${termParam}) > 0
      OR positionCaseInsensitive(name, ${termParam}) > 0
      OR positionCaseInsensitive(service_name, ${termParam}) > 0
      OR positionCaseInsensitive(status_message, ${termParam}) > 0
      OR arrayExists(v -> positionCaseInsensitive(v, ${termParam}) > 0, mapValues(attributes))
    )`);
  }

  const predicateSql =
    spanPredicates.length > 0 ? `\n        AND ${spanPredicates.join('\n        AND ')}` : '';

  const searchQuery = `
    WITH matching_traces AS (
      SELECT trace_id
      FROM default.spans
      WHERE start_time >= now() - INTERVAL {minutes:UInt32} MINUTE
        ${projectFilterSql}${predicateSql}
      GROUP BY trace_id
      ORDER BY min(start_time) DESC
      LIMIT {limitPlusOne:UInt32} OFFSET {offset:UInt32}
    )
    SELECT
      trace_id,
      argMin(service_name, (if(parent_span_id = '' OR parent_span_id = '0000000000000000', 0, 1), start_time)) AS root_service,
      argMin(name, (if(parent_span_id = '' OR parent_span_id = '0000000000000000', 0, 1), start_time)) AS root_span_name,
      groupUniqArray(service_name) AS services,
      round(max(duration_ms), 2) AS trace_duration_ms,
      count() AS span_count,
      countIf(status_code = 'ERROR') AS error_count,
      if(countIf(status_code = 'ERROR') > 0, 'ERROR', any(status_code)) AS trace_status_code,
      min(start_time) AS trace_start_time
    FROM default.spans
    WHERE start_time >= now() - INTERVAL {minutes:UInt32} MINUTE
      ${projectFilterSql}
      AND trace_id IN matching_traces
    GROUP BY trace_id
    ORDER BY trace_start_time DESC
  `;

  const servicesQuery = `
    SELECT DISTINCT service_name
    FROM default.spans
    WHERE start_time >= now() - INTERVAL {minutes:UInt32} MINUTE
      ${projectFilterSql}
    ORDER BY service_name ASC
    LIMIT 200
  `;

  return {
    searchQuery,
    servicesQuery,
    queryParams,
    limit,
    offset,
    minutes,
    parsed,
  };
}
