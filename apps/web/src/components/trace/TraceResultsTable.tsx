'use client';

import React from 'react';
import { ChevronLeft, ChevronRight, Layers } from 'lucide-react';
import type { TraceSearchItem, TraceTimeRange } from '@/lib/types';
import { cn, formatDateTime, formatMs, timeAgo } from '@/lib/utils';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

export interface TraceResultsTableProps {
  traces: TraceSearchItem[];
  activeTraceId: string | null;
  timeRange: TraceTimeRange;
  isSearching: boolean;
  hasActiveFilters: boolean;
  hasMore: boolean;
  offset: number;
  maxRowDurationMs: number;
  onSelectTrace: (traceId: string) => void;
  onPrevPage: () => void;
  onNextPage: () => void;
  onClearFilters: () => void;
}

export function TraceResultsTable({
  traces,
  activeTraceId,
  timeRange,
  isSearching,
  hasActiveFilters,
  hasMore,
  offset,
  maxRowDurationMs,
  onSelectTrace,
  onPrevPage,
  onNextPage,
  onClearFilters,
}: TraceResultsTableProps) {
  return (
    <Card className="overflow-hidden shadow-xl specular-card">
      <div className="px-5 py-3.5 border-b border-border/80 flex flex-wrap items-center justify-between gap-2 bg-secondary/30">
        <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
          <Layers className="h-3.5 w-3.5 text-primary" />
          <span>Matching Traces</span>
          <span className="text-[11px] font-normal text-muted-foreground font-mono">
            (last {timeRange})
          </span>
        </div>
        <span className="text-[11px] text-muted-foreground font-sans">
          Click any row to inspect its Gantt span waterfall
        </span>
      </div>

      {isSearching && traces.length === 0 ? (
        <div className="p-4 space-y-2.5">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="flex items-center gap-4 px-2 py-2">
              <Skeleton className="h-5 w-14 rounded-full" />
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-4 w-48 flex-1" />
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-4 w-16" />
            </div>
          ))}
        </div>
      ) : traces.length === 0 ? (
        <div className="p-12 text-center space-y-3">
          <Layers className="h-8 w-8 text-muted-foreground/60 mx-auto" />
          <h4 className="text-sm font-semibold text-foreground">No Matching Traces Found</h4>
          <p className="text-xs text-muted-foreground max-w-md mx-auto leading-relaxed">
            {hasActiveFilters
              ? 'Try relaxing your filters or expanding the time window.'
              : 'No traces have been ingested into this project within the selected time window yet.'}
          </p>
          {hasActiveFilters && (
            <Button type="button" variant="outline" size="xs" onClick={onClearFilters}>
              Clear Active Filters
            </Button>
          )}
        </div>
      ) : (
        <>
          <div className={cn('overflow-x-auto transition-opacity', isSearching && 'opacity-60')}>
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
                      onClick={() => onSelectTrace(tr.traceId)}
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
                onClick={onPrevPage}
                leftIcon={<ChevronLeft className="h-3 w-3" />}
              >
                Previous
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={!hasMore || isSearching}
                onClick={onNextPage}
                rightIcon={<ChevronRight className="h-3 w-3" />}
              >
                Next
              </Button>
            </div>
          </div>
        </>
      )}
    </Card>
  );
}
