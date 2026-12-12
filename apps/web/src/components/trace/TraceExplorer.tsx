'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Filter,
  HelpCircle,
  Layers,
  Loader2,
  RotateCw,
  Search,
  Server,
  X,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import type {
  TraceSearchItem,
  TraceSearchResponse,
  TraceTimeRange,
  TraceTreeResponse,
} from '@/lib/types';
import { formatDateTime, formatMs, timeAgo, cn } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/card';
import { TraceWaterfall } from './TraceWaterfall';

export interface TraceExplorerProps {
  initialTraceId?: string | null;
  projectId?: string;
  onSelectTraceId?: (traceId: string) => void;
}

const TIME_RANGE_OPTIONS: Array<{ value: TraceTimeRange; label: string; minutes: number }> = [
  { value: '5m', label: '5m', minutes: 5 },
  { value: '15m', label: '15m', minutes: 15 },
  { value: '1h', label: '1h', minutes: 60 },
  { value: '24h', label: '24h', minutes: 1440 },
  { value: '7d', label: '7d', minutes: 10080 },
];

const UUID_OR_HEX32_REGEX =
  /^(?:[0-9a-fA-F]{32}|[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$/;

const PAGE_LIMIT = 20;

const SYNTAX_EXAMPLES = [
  'status:ERROR',
  'service:payment-service',
  'duration:>1000ms',
  'route:/v1/checkout',
];

export function TraceExplorer({
  initialTraceId,
  projectId: propProjectId,
  onSelectTraceId,
}: TraceExplorerProps) {
  const { activeProject, isLoading: authLoading } = useAuth();
  const effectiveProjectId = propProjectId ?? activeProject?.id;

  // Search & filter state
  const [searchInput, setSearchInput] = useState(initialTraceId || '');
  const [appliedQuery, setAppliedQuery] = useState(initialTraceId || '');
  const [statusFilter, setStatusFilter] = useState<'' | 'ERROR' | 'OK'>('');
  const [serviceFilter, setServiceFilter] = useState<string>('');
  const [minDurationMs, setMinDurationMs] = useState<number | undefined>(undefined);
  const [timeRange, setTimeRange] = useState<TraceTimeRange>('1h');
  const [offset, setOffset] = useState(0);
  const [showSyntaxHelp, setShowSyntaxHelp] = useState(false);

  // Results table state
  const [searchResult, setSearchResult] = useState<TraceSearchResponse | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  // Active Waterfall state
  const [activeTraceId, setActiveTraceId] = useState<string | null>(initialTraceId || null);
  const [traceTree, setTraceTree] = useState<TraceTreeResponse | null>(null);
  const [isLoadingTree, setIsLoadingTree] = useState(false);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [copiedTraceId, setCopiedTraceId] = useState(false);

  const prevProjectIdRef = useRef<string | undefined>(effectiveProjectId);
  const waterfallRef = useRef<HTMLDivElement | null>(null);

  const activeMinutes = useMemo(() => {
    return TIME_RANGE_OPTIONS.find((opt) => opt.value === timeRange)?.minutes ?? 60;
  }, [timeRange]);

  const loadTrace = useCallback(
    async (id: string, targetProjectId?: string) => {
      const cleanId = id.trim();
      if (!cleanId) return;

      try {
        setIsLoadingTree(true);
        setTreeError(null);
        setActiveTraceId(cleanId);
        const tree = await api.getTraceTree(cleanId, targetProjectId ?? effectiveProjectId);
        setTraceTree(tree);
        if (tree.totalSpans === 0) {
          setTreeError(
            `No spans found for trace ${cleanId} in the active project.`,
          );
        }
        if (onSelectTraceId) {
          onSelectTraceId(cleanId);
        }
      } catch (err: any) {
        setTraceTree(null);
        setTreeError(
          err?.message ||
            `Failed to load trace ${cleanId}. Make sure the trace exists in this project.`,
        );
      } finally {
        setIsLoadingTree(false);
      }
    },
    [effectiveProjectId, onSelectTraceId],
  );

  const runSearch = useCallback(async () => {
    if (authLoading) return;
    try {
      setIsSearching(true);
      setSearchError(null);
      const res = await api.searchTraces({
        projectId: effectiveProjectId,
        q: appliedQuery.trim() || undefined,
        status: statusFilter || undefined,
        service: serviceFilter || undefined,
        minDurationMs,
        minutes: activeMinutes,
        limit: PAGE_LIMIT,
        offset,
      });
      setSearchResult(res);
    } catch (err: any) {
      setSearchError(err?.message || 'Failed to query traces from ClickHouse.');
    } finally {
      setIsSearching(false);
    }
  }, [
    authLoading,
    effectiveProjectId,
    appliedQuery,
    statusFilter,
    serviceFilter,
    minDurationMs,
    activeMinutes,
    offset,
  ]);

  // Reset selected trace & filters when switching projects in AppShell
  useEffect(() => {
    if (
      prevProjectIdRef.current !== undefined &&
      prevProjectIdRef.current !== effectiveProjectId
    ) {
      setOffset(0);
      setServiceFilter('');
      setActiveTraceId(null);
      setTraceTree(null);
      setTreeError(null);
    }
    prevProjectIdRef.current = effectiveProjectId;
  }, [effectiveProjectId]);

  // Execute search whenever query, filters, pagination, or active project changes
  useEffect(() => {
    runSearch();
  }, [runSearch]);

  // Load initialTraceId whenever it changes externally
  useEffect(() => {
    if (initialTraceId && !authLoading) {
      setSearchInput(initialTraceId);
      setAppliedQuery(initialTraceId);
      setOffset(0);
      loadTrace(initialTraceId, effectiveProjectId);
    }
  }, [initialTraceId, authLoading, effectiveProjectId]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchInput.trim();
    setOffset(0);
    setAppliedQuery(trimmed);

    // If user pasted a direct 32-hex / UUID trace ID, load its Gantt Waterfall right away
    if (trimmed && UUID_OR_HEX32_REGEX.test(trimmed)) {
      loadTrace(trimmed);
    }
  };

  const toggleErrorsOnly = () => {
    setOffset(0);
    setStatusFilter((prev) => (prev === 'ERROR' ? '' : 'ERROR'));
  };

  const toggleSlowThreshold = (thresholdMs: number) => {
    setOffset(0);
    setMinDurationMs((prev) => (prev === thresholdMs ? undefined : thresholdMs));
  };

  const clearAllFilters = () => {
    setSearchInput('');
    setAppliedQuery('');
    setStatusFilter('');
    setServiceFilter('');
    setMinDurationMs(undefined);
    setOffset(0);
  };

  const appendSyntaxToken = (token: string) => {
    const next = searchInput.trim() ? `${searchInput.trim()} ${token}` : token;
    setSearchInput(next);
    setAppliedQuery(next);
    setOffset(0);
  };

  const copyTraceId = (id: string) => {
    navigator.clipboard.writeText(id);
    setCopiedTraceId(true);
    setTimeout(() => setCopiedTraceId(false), 2000);
  };

  const traces: TraceSearchItem[] = searchResult?.traces || [];
  const availableServices = useMemo(() => {
    const set = new Set(searchResult?.availableServices || []);
    if (serviceFilter) set.add(serviceFilter);
    return Array.from(set).sort();
  }, [searchResult?.availableServices, serviceFilter]);

  const maxRowDurationMs = useMemo(() => {
    return Math.max(...traces.map((t) => t.durationMs), 1);
  }, [traces]);

  const hasActiveFilters = Boolean(
    appliedQuery.trim() || statusFilter || serviceFilter || minDurationMs !== undefined,
  );

  const handleSelectRow = (traceId: string) => {
    loadTrace(traceId);
    setTimeout(() => {
      waterfallRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 50);
  };

  return (
    <div className="space-y-6">
      {/* Unified Search & Multi-Attribute Filter Card */}
      <Card className="p-5 shadow-xl specular-card space-y-4">
        <form onSubmit={handleSearchSubmit} className="space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="trace-search"
              className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-2 font-sans"
            >
              <Search className="h-3.5 w-3.5 text-primary" />
              Trace Explorer &amp; Multi-Attribute Search
              {activeProject && (
                <span className="rounded-md bg-secondary/90 border border-border px-1.5 py-0.5 text-[10px] font-mono normal-case text-foreground">
                  {activeProject.name}
                </span>
              )}
            </label>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowSyntaxHelp((prev) => !prev)}
                className="text-[11px] text-muted-foreground hover:text-foreground flex items-center gap-1 transition-colors"
              >
                <HelpCircle className="h-3 w-3 text-primary" />
                Query Syntax
              </button>

              {/* Time Range Selector */}
              <div className="flex items-center rounded-lg bg-secondary/80 p-0.5 border border-border/60 text-xs font-mono">
                {TIME_RANGE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      setOffset(0);
                      setTimeRange(opt.value);
                    }}
                    className={cn(
                      'px-2 py-0.5 text-[11px] font-medium rounded transition-colors',
                      timeRange === opt.value
                        ? 'bg-card text-foreground border border-border shadow-xs'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                    title={`Search traces from last ${opt.label}`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Search Input Row */}
          <div className="flex flex-col sm:flex-row items-center gap-3">
            <div className="relative flex-1 w-full">
              <Layers className="absolute left-3.5 top-3 h-4 w-4 text-muted-foreground" />
              <input
                id="trace-search"
                type="text"
                placeholder="Paste trace ID OR search: status:ERROR service:payment-service duration:>500ms route:/v1/checkout..."
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                className="w-full rounded-xl bg-secondary/80 border border-border pl-10 pr-9 py-2 text-xs sm:text-sm font-mono text-foreground placeholder-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary transition-colors shadow-inner"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    setAppliedQuery('');
                    setOffset(0);
                  }}
                  className="absolute right-3 top-2.5 p-0.5 text-muted-foreground hover:text-foreground transition-colors"
                  title="Clear search input"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <Button
                type="submit"
                variant="primary"
                size="md"
                isLoading={isSearching}
                className="flex-1 sm:flex-initial h-10 px-4"
                leftIcon={<Search className="h-3.5 w-3.5" />}
              >
                Search Traces
              </Button>
              <Button
                type="button"
                variant="outline"
                size="md"
                onClick={runSearch}
                disabled={isSearching}
                className="h-10 px-3"
                title="Refresh results"
                leftIcon={
                  <RotateCw
                    className={cn('h-3.5 w-3.5', isSearching && 'animate-spin')}
                  />
                }
              >
                Refresh
              </Button>
            </div>
          </div>

          {/* Collapsible Syntax Cheatsheet */}
          {showSyntaxHelp && (
            <div className="rounded-xl border border-border/80 bg-secondary/50 p-3 text-[11px] text-muted-foreground flex flex-wrap items-center gap-2">
              <span className="font-semibold text-foreground">Click to append:</span>
              {SYNTAX_EXAMPLES.map((ex) => (
                <button
                  key={ex}
                  type="button"
                  onClick={() => appendSyntaxToken(ex)}
                  className="px-2 py-0.5 rounded-md bg-card border border-border font-mono text-[11px] text-primary hover:border-primary/60 transition-colors"
                >
                  {ex}
                </button>
              ))}
              <span className="ml-auto text-[10px]">
                Supports quoted phrases (e.g. &quot;Lock wait timeout&quot;) and direct 32-hex / UUID lookup.
              </span>
            </div>
          )}

          {/* Quick-Filter Pills & Service Facet Dropdown */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-medium text-muted-foreground flex items-center gap-1 mr-1">
                <Filter className="h-3 w-3" />
                Filters:
              </span>

              <button
                type="button"
                onClick={toggleErrorsOnly}
                className={cn(
                  'px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors flex items-center gap-1.5',
                  statusFilter === 'ERROR'
                    ? 'border-destructive/60 bg-destructive/15 text-destructive font-semibold'
                    : 'border-border/80 bg-secondary/60 text-muted-foreground hover:text-foreground hover:bg-secondary',
                )}
              >
                <span
                  className={cn(
                    'h-1.5 w-1.5 rounded-full',
                    statusFilter === 'ERROR' ? 'bg-destructive' : 'bg-destructive/60',
                  )}
                />
                Errors Only
              </button>

              <button
                type="button"
                onClick={() => toggleSlowThreshold(500)}
                className={cn(
                  'px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors flex items-center gap-1.5',
                  minDurationMs === 500
                    ? 'border-amber-500/60 bg-amber-500/15 text-amber-600 dark:text-amber-300 font-semibold'
                    : 'border-border/80 bg-secondary/60 text-muted-foreground hover:text-foreground hover:bg-secondary',
                )}
              >
                <Clock className="h-3 w-3" />
                Slow &gt; 500ms
              </button>

              <button
                type="button"
                onClick={() => toggleSlowThreshold(2000)}
                className={cn(
                  'px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors flex items-center gap-1.5',
                  minDurationMs === 2000
                    ? 'border-destructive/60 bg-destructive/15 text-destructive font-semibold'
                    : 'border-border/80 bg-secondary/60 text-muted-foreground hover:text-foreground hover:bg-secondary',
                )}
              >
                <Clock className="h-3 w-3" />
                Slow &gt; 2s
              </button>

              {/* Service Facet Dropdown */}
              <div className="relative flex items-center">
                <Server className="h-3 w-3 text-muted-foreground absolute left-2.5 pointer-events-none" />
                <select
                  aria-label="Filter by service"
                  value={serviceFilter}
                  onChange={(e) => {
                    setOffset(0);
                    setServiceFilter(e.target.value);
                  }}
                  className="h-7 rounded-lg border border-border/80 bg-secondary/60 pl-7 pr-6 text-[11px] font-medium text-foreground focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer"
                >
                  <option value="">All Services ({availableServices.length})</option>
                  {availableServices.map((svc) => (
                    <option key={svc} value={svc}>
                      {svc}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="text-[11px] text-muted-foreground hover:text-foreground flex items-center gap-1 underline underline-offset-2"
              >
                <X className="h-3 w-3" />
                Clear filters
              </button>
            )}
          </div>
        </form>
      </Card>

      {/* Search Error Banner */}
      {searchError && (
        <Card className="border-destructive/40 bg-destructive/10 p-4 text-xs text-destructive flex items-start gap-3">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold">Trace Search Failed</span>
            <p className="mt-0.5 text-foreground/80">{searchError}</p>
          </div>
        </Card>
      )}

      {/* Trace Results Table */}
      <Card className="overflow-hidden shadow-xl specular-card">
        <div className="px-5 py-3.5 border-b border-border/80 flex flex-wrap items-center justify-between gap-2 bg-secondary/30">
          <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
            <Layers className="h-3.5 w-3.5 text-primary" />
            Matching Traces
            <span className="text-[11px] font-normal text-muted-foreground font-mono">
              (last {timeRange})
            </span>
          </div>
          <span className="text-[11px] text-muted-foreground font-sans">
            Click any row to inspect its Gantt span waterfall
          </span>
        </div>

        {isSearching && traces.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Loader2 className="h-6 w-6 animate-spin text-primary mx-auto" />
            <p className="text-xs text-muted-foreground">
              Querying ClickHouse spans...
            </p>
          </div>
        ) : traces.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Layers className="h-8 w-8 text-muted-foreground/60 mx-auto" />
            <h4 className="text-sm font-semibold text-foreground">
              No Matching Traces Found
            </h4>
            <p className="text-xs text-muted-foreground max-w-md mx-auto leading-relaxed">
              {hasActiveFilters
                ? 'Try relaxing your filters or expanding the time window.'
                : 'No traces have been ingested into this project within the selected time window yet.'}
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-border/80 bg-secondary/20 text-[11px] uppercase tracking-wider text-muted-foreground font-sans">
                    <th className="py-2.5 px-4 font-semibold">Status</th>
                    <th className="py-2.5 px-4 font-semibold">Trace ID</th>
                    <th className="py-2.5 px-4 font-semibold">Root Operation</th>
                    <th className="py-2.5 px-4 font-semibold">Services</th>
                    <th className="py-2.5 px-4 font-semibold w-40">Duration</th>
                    <th className="py-2.5 px-4 font-semibold">Spans</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {traces.map((tr) => {
                    const isSelected = activeTraceId === tr.traceId;
                    const isError = tr.statusCode === 'ERROR' || tr.errorCount > 0;
                    const durationPct = Math.min(
                      100,
                      Math.max(4, Math.round((tr.durationMs / maxRowDurationMs) * 100)),
                    );

                    return (
                      <tr
                        key={tr.traceId}
                        onClick={() => handleSelectRow(tr.traceId)}
                        className={cn(
                          'cursor-pointer transition-colors hover:bg-secondary/50',
                          isSelected && 'bg-primary/10 hover:bg-primary/15',
                        )}
                      >
                        <td className="py-3 px-4 whitespace-nowrap">
                          {isError ? (
                            <Badge variant="danger" size="xs">
                              ERROR
                            </Badge>
                          ) : (
                            <Badge variant="success" size="xs">
                              OK
                            </Badge>
                          )}
                        </td>

                        <td className="py-3 px-4 whitespace-nowrap font-mono text-[11px] text-primary">
                          <span title={tr.traceId}>{tr.traceId.slice(0, 12)}…</span>
                        </td>

                        <td className="py-3 px-4 max-w-[260px]">
                          <div className="font-semibold text-foreground truncate">
                            {tr.rootService}
                          </div>
                          <div
                            className="text-[11px] font-mono text-muted-foreground truncate"
                            title={tr.rootSpanName}
                          >
                            {tr.rootSpanName}
                          </div>
                        </td>

                        <td className="py-3 px-4">
                          <div className="flex flex-wrap items-center gap-1 max-w-[220px]">
                            {tr.services.slice(0, 3).map((svc) => (
                              <span
                                key={svc}
                                className="px-1.5 py-0.5 rounded bg-secondary/80 border border-border/70 text-[10px] font-mono text-foreground/90"
                              >
                                {svc}
                              </span>
                            ))}
                            {tr.services.length > 3 && (
                              <span className="text-[10px] text-muted-foreground font-mono">
                                +{tr.services.length - 3}
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="space-y-1">
                            <div className="font-mono font-semibold tabular-nums text-foreground">
                              {formatMs(tr.durationMs)}
                            </div>
                            <div className="h-1.5 w-28 rounded-full bg-secondary overflow-hidden">
                              <div
                                className={cn(
                                  'h-full rounded-full transition-all',
                                  isError
                                    ? 'bg-destructive'
                                    : tr.durationMs >= 1000
                                      ? 'bg-amber-500'
                                      : 'bg-primary',
                                )}
                                style={{ width: `${durationPct}%` }}
                              />
                            </div>
                          </div>
                        </td>

                        <td className="py-3 px-4 whitespace-nowrap font-sans">
                          <span className="font-semibold text-foreground tabular-nums">
                            {tr.spanCount}
                          </span>{' '}
                          <span className="text-muted-foreground">
                            {tr.spanCount === 1 ? 'span' : 'spans'}
                          </span>
                          {tr.errorCount > 0 && (
                            <span className="ml-1.5 text-[11px] font-semibold text-destructive tabular-nums">
                              · {tr.errorCount} err
                            </span>
                          )}
                        </td>

                        <td
                          className="py-3 px-4 whitespace-nowrap text-right text-muted-foreground text-[11px] tabular-nums"
                          title={formatDateTime(tr.startTime)}
                        >
                          {timeAgo(tr.startTime)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            <div className="px-5 py-3 border-t border-border/80 flex items-center justify-between text-xs text-muted-foreground bg-secondary/20">
              <span>
                Showing{' '}
                <strong className="text-foreground tabular-nums">
                  {offset + 1}–{offset + traces.length}
                </strong>
              </span>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={offset === 0 || isSearching}
                  onClick={() => setOffset((prev) => Math.max(0, prev - PAGE_LIMIT))}
                  leftIcon={<ChevronLeft className="h-3 w-3" />}
                >
                  Previous
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={!searchResult?.hasMore || isSearching}
                  onClick={() => setOffset((prev) => prev + PAGE_LIMIT)}
                  rightIcon={<ChevronRight className="h-3 w-3" />}
                >
                  Next
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>

      {/* Waterfall Error Message */}
      {treeError && (
        <Card className="border-destructive/40 bg-destructive/10 p-5 text-xs text-destructive flex items-start gap-3">
          <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold">Trace Not Found or Query Failed</span>
            <p className="mt-1 text-foreground/80 leading-relaxed">{treeError}</p>
          </div>
        </Card>
      )}

      {/* Active Trace Tree Waterfall */}
      <div ref={waterfallRef}>
        {isLoadingTree ? (
          <Card className="p-12 text-center space-y-3 specular-card">
            <Loader2 className="h-8 w-8 animate-spin text-primary mx-auto mb-2" />
            <h4 className="text-sm font-semibold text-foreground">
              Reconstructing Trace Call Hierarchy...
            </h4>
            <p className="text-xs text-muted-foreground max-w-sm mx-auto leading-relaxed">
              Traversing parent-child span edges and synthesizing critical failure path in linear time
            </p>
          </Card>
        ) : traceTree && traceTree.totalSpans > 0 ? (
          <div className="space-y-4">
            {/* Trace Summary Bar */}
            <Card className="p-4 flex flex-wrap items-center justify-between gap-4 specular-card">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-xs font-semibold text-muted-foreground font-sans">
                  TRACE:
                </span>
                <div className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-secondary/80 border border-border text-xs font-mono text-primary font-medium">
                  <span className="select-all">{traceTree.traceId}</span>
                  <button
                    type="button"
                    onClick={() => copyTraceId(traceTree.traceId)}
                    className="p-0.5 text-muted-foreground hover:text-foreground transition-colors"
                    title="Copy Trace ID"
                  >
                    {copiedTraceId ? (
                      <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                  </button>
                </div>
                {traceTree.hasErrors ? (
                  <Badge variant="danger" size="xs" pulse>
                    ERROR DETECTED
                  </Badge>
                ) : (
                  <Badge variant="success" size="xs">
                    SUCCESSFUL TRACE
                  </Badge>
                )}
              </div>

              <div className="flex items-center gap-4 text-xs text-muted-foreground font-sans">
                <div>
                  Spans: <strong className="text-foreground">{traceTree.totalSpans}</strong>
                </div>
                <div>
                  Duration:{' '}
                  <strong className="text-foreground tabular-nums">
                    {formatMs(traceTree.durationMs)}
                  </strong>
                </div>
                <div className="hidden sm:block">
                  Services:{' '}
                  <strong className="text-foreground">{traceTree.services.join(', ')}</strong>
                </div>
              </div>
            </Card>

            {/* Interactive Gantt Waterfall */}
            <TraceWaterfall tree={traceTree} />
          </div>
        ) : null}
      </div>
    </div>
  );
}
