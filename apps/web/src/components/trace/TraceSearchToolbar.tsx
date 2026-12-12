'use client';

import React, { useState } from 'react';
import {
  Clock,
  Filter,
  HelpCircle,
  Layers,
  RotateCw,
  Search,
  Server,
  X,
} from 'lucide-react';
import type { TraceTimeRange } from '@/lib/types';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/card';
import { Select } from '@/components/ui/Select';

export const TRACE_TIME_RANGE_OPTIONS: Array<{
  value: TraceTimeRange;
  label: string;
  minutes: number;
}> = [
  { value: '5m', label: '5m', minutes: 5 },
  { value: '15m', label: '15m', minutes: 15 },
  { value: '1h', label: '1h', minutes: 60 },
  { value: '24h', label: '24h', minutes: 1440 },
  { value: '7d', label: '7d', minutes: 10080 },
];

const SYNTAX_EXAMPLES = [
  'status:ERROR',
  'service:payment-service',
  'duration:>1000ms',
  'route:/v1/checkout',
];

export interface TraceSearchToolbarProps {
  projectName?: string;
  searchInput: string;
  onSearchInputChange: (value: string) => void;
  onClearSearchInput: () => void;
  onSubmitSearch: (e: React.FormEvent) => void;
  onRefresh: () => void;
  isSearching: boolean;
  timeRange: TraceTimeRange;
  onTimeRangeChange: (range: TraceTimeRange) => void;
  statusFilter: '' | 'ERROR' | 'OK';
  onToggleErrorsOnly: () => void;
  minDurationMs: number | undefined;
  onToggleSlowThreshold: (thresholdMs: number) => void;
  serviceFilter: string;
  onServiceFilterChange: (service: string) => void;
  availableServices: string[];
  hasActiveFilters: boolean;
  onClearAllFilters: () => void;
  onAppendSyntaxToken: (token: string) => void;
}

export function TraceSearchToolbar({
  projectName,
  searchInput,
  onSearchInputChange,
  onClearSearchInput,
  onSubmitSearch,
  onRefresh,
  isSearching,
  timeRange,
  onTimeRangeChange,
  statusFilter,
  onToggleErrorsOnly,
  minDurationMs,
  onToggleSlowThreshold,
  serviceFilter,
  onServiceFilterChange,
  availableServices,
  hasActiveFilters,
  onClearAllFilters,
  onAppendSyntaxToken,
}: TraceSearchToolbarProps) {
  const [showSyntaxHelp, setShowSyntaxHelp] = useState(false);

  return (
    <Card className="p-5 shadow-xl specular-card space-y-4">
      <form onSubmit={onSubmitSearch} className="space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor="trace-search"
            className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex flex-wrap items-center gap-2 font-sans"
          >
            <span className="inline-flex items-center gap-2">
              <Search className="h-3.5 w-3.5 text-primary shrink-0" />
              <span>Trace Explorer</span>
            </span>
            {projectName && (
              <span className="rounded-md bg-secondary/90 border border-border px-1.5 py-0.5 text-[10px] font-mono normal-case text-foreground whitespace-nowrap">
                {projectName}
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

            <div className="flex items-center rounded-lg bg-secondary/80 p-0.5 border border-border/60 text-xs font-mono">
              {TRACE_TIME_RANGE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onTimeRangeChange(opt.value)}
                  className={cn(
                    'px-2 py-0.5 text-[11px] font-medium rounded transition-colors',
                    timeRange === opt.value
                      ? 'bg-card text-foreground border border-border shadow-sm'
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
            <Layers className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none shrink-0" />
            <input
              id="trace-search"
              type="text"
              placeholder="Paste trace ID or search: status:ERROR service:payment..."
              value={searchInput}
              onChange={(e) => onSearchInputChange(e.target.value)}
              className="w-full h-10 rounded-xl bg-secondary/80 border border-border pl-10 pr-9 text-xs sm:text-sm font-mono text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary transition-colors shadow-inner"
            />
            {searchInput && (
              <button
                type="button"
                onClick={onClearSearchInput}
                className="absolute right-3 top-2.5 p-0.5 text-muted-foreground hover:text-foreground transition-colors"
                title="Clear search input"
                aria-label="Clear search input"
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
              onClick={onRefresh}
              disabled={isSearching}
              className="h-10 px-3"
              title="Refresh results"
              leftIcon={<RotateCw className={cn('h-3.5 w-3.5', isSearching && 'animate-spin')} />}
            >
              Refresh
            </Button>
          </div>
        </div>

        {showSyntaxHelp && (
          <div className="rounded-xl border border-border/80 bg-secondary/50 p-3 text-[11px] text-muted-foreground flex flex-wrap items-center gap-2">
            <span className="font-semibold text-foreground">Click to append:</span>
            {SYNTAX_EXAMPLES.map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => onAppendSyntaxToken(ex)}
                className="px-2 py-0.5 rounded-md bg-card border border-border font-mono text-[11px] text-primary hover:border-primary/60 transition-colors"
              >
                {ex}
              </button>
            ))}
            <span className="ml-auto text-[10px]">
              Supports quoted phrases (e.g. &quot;Lock wait timeout&quot;) and direct 32-hex / UUID
              lookup.
            </span>
          </div>
        )}

        {/* Quick-Filter Pills & Service Facet */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-muted-foreground flex items-center gap-1 mr-1">
              <Filter className="h-3 w-3" />
              Filters:
            </span>

            <button
              type="button"
              onClick={onToggleErrorsOnly}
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
              onClick={() => onToggleSlowThreshold(500)}
              className={cn(
                'px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors flex items-center gap-1.5',
                minDurationMs === 500
                  ? 'border-amber-500/60 bg-amber-500/15 text-amber-700 dark:text-amber-300 font-semibold'
                  : 'border-border/80 bg-secondary/60 text-muted-foreground hover:text-foreground hover:bg-secondary',
              )}
            >
              <Clock className="h-3 w-3" />
              Slow &gt; 500ms
            </button>

            <button
              type="button"
              onClick={() => onToggleSlowThreshold(2000)}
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

            <Select
              aria-label="Filter by service"
              leftIcon={<Server className="h-3 w-3" />}
              className="h-8 py-1 bg-secondary/60 text-[11px] font-medium"
              value={serviceFilter}
              onChange={(e) => onServiceFilterChange(e.target.value)}
            >
              <option value="">All Services ({availableServices.length})</option>
              {availableServices.map((svc) => (
                <option key={svc} value={svc}>
                  {svc}
                </option>
              ))}
            </Select>
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={onClearAllFilters}
              className="text-[11px] text-muted-foreground hover:text-foreground flex items-center gap-1 underline underline-offset-2"
            >
              <X className="h-3 w-3" />
              Clear filters
            </button>
          )}
        </div>
      </form>
    </Card>
  );
}
