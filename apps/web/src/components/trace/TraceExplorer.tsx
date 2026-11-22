'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Database,
  History,
  Layers,
  Loader2,
  Play,
  RotateCw,
  Search,
  Sparkles,
} from 'lucide-react';
import { api } from '@/lib/api';
import type { RecentTraceItem, TraceTreeResponse } from '@/lib/types';
import { formatDateTime, formatMs, timeAgo, cn } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { TraceWaterfall } from './TraceWaterfall';

export interface TraceExplorerProps {
  initialTraceId?: string | null;
  onSelectTraceId?: (traceId: string) => void;
}

export function TraceExplorer({
  initialTraceId,
  onSelectTraceId,
}: TraceExplorerProps) {
  const [searchInput, setSearchInput] = useState(initialTraceId || '');
  const [activeTraceId, setActiveTraceId] = useState<string | null>(initialTraceId || null);
  const [traceTree, setTraceTree] = useState<TraceTreeResponse | null>(null);
  const [recentTraces, setRecentTraces] = useState<RecentTraceItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingRecents, setIsLoadingRecents] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copiedTraceId, setCopiedTraceId] = useState(false);

  // Load recent traces on mount
  const fetchRecentTraces = async () => {
    try {
      setIsLoadingRecents(true);
      const list = await api.getRecentTraces(15);
      setRecentTraces(list);
    } catch {
      // ignore
    } finally {
      setIsLoadingRecents(false);
    }
  };

  useEffect(() => {
    fetchRecentTraces();
  }, []);

  // Whenever initialTraceId changes externally, load it
  useEffect(() => {
    if (initialTraceId && initialTraceId !== activeTraceId) {
      setSearchInput(initialTraceId);
      loadTrace(initialTraceId);
    }
  }, [initialTraceId]);

  const loadTrace = async (id: string) => {
    const cleanId = id.trim();
    if (!cleanId) return;

    try {
      setIsLoading(true);
      setErrorMessage(null);
      setActiveTraceId(cleanId);
      const tree = await api.getTraceTree(cleanId);
      setTraceTree(tree);
      if (onSelectTraceId) {
        onSelectTraceId(cleanId);
      }
    } catch (err: any) {
      setTraceTree(null);
      setErrorMessage(
        err?.message || `Failed to load trace ${cleanId}. Make sure the trace exists in ClickHouse.`,
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchInput.trim()) {
      loadTrace(searchInput.trim());
    }
  };

  const copyTraceId = (id: string) => {
    navigator.clipboard.writeText(id);
    setCopiedTraceId(true);
    setTimeout(() => setCopiedTraceId(false), 2000);
  };

  return (
    <div className="space-y-6">
      {/* Top Search Card */}
      <Card className="p-5 shadow-xl specular-card">
        <form onSubmit={handleSearchSubmit} className="space-y-3.5">
          <div className="flex items-center justify-between">
            <label
              htmlFor="trace-search"
              className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-2 font-sans"
            >
              <Search className="h-3.5 w-3.5 text-primary" />
              Trace Lookup &amp; Call Hierarchy
            </label>
            <span className="text-[11px] text-muted-foreground font-sans">
              32-hex / UUID
            </span>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-3">
            <div className="relative flex-1 w-full">
              <Layers className="absolute left-3.5 top-3 h-4 w-4 text-muted-foreground" />
              <input
                id="trace-search"
                type="text"
                placeholder="Enter trace ID (e.g. 7a901932-fbf3-e991-d295-9def593942a5)..."
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                className="w-full rounded-xl bg-secondary/80 border border-border pl-10 pr-4 py-2 text-xs sm:text-sm font-mono text-foreground placeholder-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary transition-colors shadow-inner"
              />
            </div>
            <Button
              type="submit"
              variant="primary"
              size="md"
              isLoading={isLoading}
              className="w-full sm:w-auto h-10 px-4"
              leftIcon={<Search className="h-3.5 w-3.5" />}
            >
              Fetch Waterfall
            </Button>
          </div>
        </form>

        {/* Quick-Select Recent Traces Chips */}
        {recentTraces.length > 0 && (
          <div className="mt-4 pt-3 border-t border-border/80">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1.5 font-sans">
                <History className="h-3 w-3 text-telemetry-purple" />
                Recent Ingested Traces (ClickHouse):
              </span>
              <button
                onClick={fetchRecentTraces}
                className="text-[11px] text-muted-foreground hover:text-foreground flex items-center gap-1 transition-colors"
                title="Refresh recent traces"
              >
                <RotateCw className={cn('h-2.5 w-2.5', isLoadingRecents && 'animate-spin')} />
                Refresh
              </button>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-1.5 pt-0.5">
              {recentTraces.map((tr) => {
                const isSelected = activeTraceId === tr.traceId;
                const isError = tr.statusCode === 'ERROR';

                return (
                  <button
                    key={tr.traceId}
                    onClick={() => {
                      setSearchInput(tr.traceId);
                      loadTrace(tr.traceId);
                    }}
                    className={cn(
                      'shrink-0 flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-mono transition-all duration-150 select-none',
                      isSelected
                        ? 'border-primary bg-primary/20 text-foreground font-semibold shadow-xs'
                        : isError
                          ? 'border-destructive/30 bg-destructive/10 text-destructive hover:bg-destructive/15'
                          : 'border-border/80 bg-secondary/60 text-muted-foreground hover:text-foreground hover:bg-secondary hover:border-slate-300 dark:hover:border-white/[0.12]',
                    )}
                  >
                    <span
                      className={cn(
                        'h-1.5 w-1.5 rounded-full',
                        isError ? 'bg-destructive animate-pulse' : 'bg-emerald-500',
                      )}
                    />
                    <span className="font-sans font-semibold text-[11px]">
                      {tr.rootService}
                    </span>
                    <span className="text-muted-foreground text-[10px] tabular-nums">
                      {formatMs(tr.durationMs)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </Card>

      {/* Error Message */}
      {errorMessage && (
        <Card className="border-destructive/40 bg-destructive/10 p-5 text-xs text-destructive flex items-start gap-3">
          <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold">Trace Not Found or Query Failed</span>
            <p className="mt-1 text-foreground/80 leading-relaxed">{errorMessage}</p>
          </div>
        </Card>
      )}

      {/* Active Trace Tree View */}
      {isLoading ? (
        <Card className="p-12 text-center space-y-3 specular-card">
          <Loader2 className="h-8 w-8 animate-spin text-primary mx-auto mb-2" />
          <h4 className="text-sm font-semibold text-foreground">
            Reconstructing Trace Call Hierarchy...
          </h4>
          <p className="text-xs text-muted-foreground max-w-sm mx-auto leading-relaxed">
            Traversing parent-child span edges and synthesizing critical failure path in linear time
          </p>
        </Card>
      ) : traceTree ? (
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
      ) : !errorMessage ? (
        <Card className="p-16 text-center specular-card">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-secondary/80 border border-border/80 text-muted-foreground mb-3">
            <Layers className="h-6 w-6 text-muted-foreground" />
          </div>
          <h4 className="text-sm font-semibold text-foreground">
            Select or Enter a Trace ID
          </h4>
          <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto leading-relaxed">
            Click on one of the recent traces above, or paste any UUID from your monitored microservices to render the flame-graph waterfall.
          </p>
        </Card>
      ) : null}
    </div>
  );
}
