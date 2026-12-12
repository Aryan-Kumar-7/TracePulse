'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Copy, Loader2 } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import type {
  TraceSearchItem,
  TraceSearchResponse,
  TraceTimeRange,
  TraceTreeResponse,
} from '@/lib/types';
import { formatMs } from '@/lib/utils';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/card';
import {
  TRACE_TIME_RANGE_OPTIONS,
  TraceSearchToolbar,
} from './TraceSearchToolbar';
import { TraceResultsTable } from './TraceResultsTable';
import { TraceWaterfall } from './TraceWaterfall';

export interface TraceExplorerProps {
  initialTraceId?: string | null;
  projectId?: string;
  onSelectTraceId?: (traceId: string) => void;
}

const UUID_OR_HEX32_REGEX =
  /^(?:[0-9a-fA-F]{32}|[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$/;

const PAGE_LIMIT = 20;

export function TraceExplorer({
  initialTraceId,
  projectId: propProjectId,
  onSelectTraceId,
}: TraceExplorerProps) {
  const { activeProject, isLoading: authLoading } = useAuth();
  const effectiveProjectId = propProjectId ?? activeProject?.id;

  const [searchInput, setSearchInput] = useState(initialTraceId || '');
  const [appliedQuery, setAppliedQuery] = useState(initialTraceId || '');
  const [statusFilter, setStatusFilter] = useState<'' | 'ERROR' | 'OK'>('');
  const [serviceFilter, setServiceFilter] = useState<string>('');
  const [minDurationMs, setMinDurationMs] = useState<number | undefined>(undefined);
  const [timeRange, setTimeRange] = useState<TraceTimeRange>('1h');
  const [offset, setOffset] = useState(0);

  const [searchResult, setSearchResult] = useState<TraceSearchResponse | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [activeTraceId, setActiveTraceId] = useState<string | null>(initialTraceId || null);
  const [traceTree, setTraceTree] = useState<TraceTreeResponse | null>(null);
  const [isLoadingTree, setIsLoadingTree] = useState(false);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [copiedTraceId, setCopiedTraceId] = useState(false);

  const prevProjectIdRef = useRef<string | undefined>(effectiveProjectId);
  const searchSeqRef = useRef(0);
  const treeSeqRef = useRef(0);
  const waterfallRef = useRef<HTMLDivElement | null>(null);

  const activeMinutes = useMemo(() => {
    return TRACE_TIME_RANGE_OPTIONS.find((opt) => opt.value === timeRange)?.minutes ?? 60;
  }, [timeRange]);

  const loadTrace = useCallback(
    async (id: string, targetProjectId?: string) => {
      const cleanId = id.trim();
      if (!cleanId) return;
      const seq = ++treeSeqRef.current;

      try {
        setIsLoadingTree(true);
        setTreeError(null);
        setActiveTraceId(cleanId);
        const tree = await api.getTraceTree(cleanId, targetProjectId ?? effectiveProjectId);
        if (treeSeqRef.current !== seq) return;
        setTraceTree(tree);
        if (tree.totalSpans === 0) {
          setTreeError(`No spans found for trace ${cleanId} in the active project.`);
        }
        onSelectTraceId?.(cleanId);
      } catch (err: any) {
        if (treeSeqRef.current !== seq) return;
        setTraceTree(null);
        setTreeError(
          err?.message ||
            `Failed to load trace ${cleanId}. Make sure the trace exists in this project.`,
        );
      } finally {
        if (treeSeqRef.current === seq) {
          setIsLoadingTree(false);
        }
      }
    },
    [effectiveProjectId, onSelectTraceId],
  );

  const runSearch = useCallback(async () => {
    if (authLoading) return;
    const seq = ++searchSeqRef.current;

    if (!effectiveProjectId) {
      setSearchResult(null);
      setIsSearching(false);
      return;
    }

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
      if (searchSeqRef.current !== seq) return;
      setSearchResult(res);
    } catch (err: any) {
      if (searchSeqRef.current !== seq) return;
      setSearchError(err?.message || 'Failed to query traces from ClickHouse.');
    } finally {
      if (searchSeqRef.current === seq) {
        setIsSearching(false);
      }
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

  // Reset selected trace, search results & filters when switching projects in AppShell
  useEffect(() => {
    if (
      prevProjectIdRef.current !== undefined &&
      prevProjectIdRef.current !== effectiveProjectId
    ) {
      setOffset(0);
      setServiceFilter('');
      setSearchResult(null);
      setActiveTraceId(null);
      setTraceTree(null);
      setTreeError(null);
      setSearchError(null);
    }
    prevProjectIdRef.current = effectiveProjectId;
  }, [effectiveProjectId]);

  useEffect(() => {
    runSearch();
  }, [runSearch]);

  useEffect(() => {
    if (initialTraceId && !authLoading && effectiveProjectId) {
      setSearchInput(initialTraceId);
      setAppliedQuery(initialTraceId);
      setOffset(0);
      loadTrace(initialTraceId, effectiveProjectId);
    }
  }, [initialTraceId, authLoading, effectiveProjectId, loadTrace]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchInput.trim();
    setOffset(0);
    setAppliedQuery(trimmed);

    if (trimmed && UUID_OR_HEX32_REGEX.test(trimmed)) {
      loadTrace(trimmed);
    }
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

  const maxRowDurationMs = useMemo(
    () => Math.max(...traces.map((t) => t.durationMs), 1),
    [traces],
  );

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
      <TraceSearchToolbar
        projectName={activeProject?.name}
        searchInput={searchInput}
        onSearchInputChange={setSearchInput}
        onClearSearchInput={() => {
          setSearchInput('');
          setAppliedQuery('');
          setOffset(0);
        }}
        onSubmitSearch={handleSearchSubmit}
        onRefresh={runSearch}
        isSearching={isSearching}
        timeRange={timeRange}
        onTimeRangeChange={(range) => {
          setOffset(0);
          setTimeRange(range);
        }}
        statusFilter={statusFilter}
        onToggleErrorsOnly={() => {
          setOffset(0);
          setStatusFilter((prev) => (prev === 'ERROR' ? '' : 'ERROR'));
        }}
        minDurationMs={minDurationMs}
        onToggleSlowThreshold={(threshold) => {
          setOffset(0);
          setMinDurationMs((prev) => (prev === threshold ? undefined : threshold));
        }}
        serviceFilter={serviceFilter}
        onServiceFilterChange={(svc) => {
          setOffset(0);
          setServiceFilter(svc);
        }}
        availableServices={availableServices}
        hasActiveFilters={hasActiveFilters}
        onClearAllFilters={clearAllFilters}
        onAppendSyntaxToken={appendSyntaxToken}
      />

      {searchError && (
        <Card
          role="alert"
          className="border-destructive/40 bg-destructive/10 p-4 text-xs text-destructive flex items-start gap-3"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold">Trace Search Failed</span>
            <p className="mt-0.5 text-foreground/80">{searchError}</p>
          </div>
        </Card>
      )}

      <TraceResultsTable
        traces={traces}
        activeTraceId={activeTraceId}
        timeRange={timeRange}
        isSearching={isSearching}
        hasActiveFilters={hasActiveFilters}
        hasMore={Boolean(searchResult?.hasMore)}
        offset={offset}
        maxRowDurationMs={maxRowDurationMs}
        onSelectTrace={handleSelectRow}
        onPrevPage={() => setOffset((prev) => Math.max(0, prev - PAGE_LIMIT))}
        onNextPage={() => setOffset((prev) => prev + PAGE_LIMIT)}
        onClearFilters={clearAllFilters}
      />

      {treeError && (
        <Card
          role="alert"
          className="border-destructive/40 bg-destructive/10 p-5 text-xs text-destructive flex items-start gap-3"
        >
          <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold">Trace Not Found or Query Failed</span>
            <p className="mt-1 text-foreground/80 leading-relaxed">{treeError}</p>
          </div>
        </Card>
      )}

      <div ref={waterfallRef}>
        {isLoadingTree ? (
          <Card className="p-12 text-center space-y-3 specular-card">
            <Loader2 className="h-8 w-8 animate-spin text-primary mx-auto mb-2" />
            <h4 className="text-sm font-semibold text-foreground">
              Reconstructing Trace Call Hierarchy...
            </h4>
            <p className="text-xs text-muted-foreground max-w-sm mx-auto leading-relaxed">
              Traversing parent-child span edges and synthesizing critical failure path in linear
              time
            </p>
          </Card>
        ) : traceTree && traceTree.totalSpans > 0 ? (
          <div className="space-y-4">
            <Card className="p-4 flex flex-wrap items-center justify-between gap-4 specular-card">
              <div className="flex flex-wrap items-center gap-3 min-w-0">
                <span className="text-xs font-semibold text-muted-foreground font-sans">
                  TRACE:
                </span>
                <div className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-secondary/80 border border-border text-xs font-mono text-primary font-medium min-w-0 max-w-full">
                  <span className="select-all truncate">{traceTree.traceId}</span>
                  <button
                    type="button"
                    onClick={() => copyTraceId(traceTree.traceId)}
                    className="p-0.5 text-muted-foreground hover:text-foreground transition-colors shrink-0"
                    title="Copy Trace ID"
                    aria-label="Copy Trace ID"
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

              <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground font-sans">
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

            <TraceWaterfall tree={traceTree} />
          </div>
        ) : null}
      </div>
    </div>
  );
}
