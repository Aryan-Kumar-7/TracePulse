'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Code,
  Database,
  Filter,
  Globe,
  Info,
  Layers,
  Search,
  Server,
  Zap,
} from 'lucide-react';
import type {
  SpanTreeNode,
  CriticalFailurePath,
  TraceTreeResponse,
} from '@/lib/types';
import { formatMs, cn } from '@/lib/utils';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { SpanDrawer } from './SpanDrawer';

export interface TraceWaterfallProps {
  tree: TraceTreeResponse;
}

interface FlattenedSpanItem {
  node: SpanTreeNode;
  depth: number;
  hasChildren: boolean;
  isExpanded: boolean;
  offsetMs: number;
  durationMs: number;
  selfTimeMs: number;
  leftPct: number;
  widthPct: number;
  isRootCause: boolean;
  isOnCriticalPath: boolean;
  ancestorGuideLines: boolean[];
  isLastChild: boolean;
}

interface ServicePalette {
  color: string;
  bgBadge: string;
  borderBadge: string;
  textBadge: string;
  bar: string;
  glow: string;
}

const SERVICE_PALETTES: ServicePalette[] = [
  {
    color: '#06b6d4',
    bgBadge: 'bg-cyan-500/15',
    borderBadge: 'border-cyan-500/30',
    textBadge: 'text-cyan-700 dark:text-cyan-300',
    bar: 'bg-cyan-500',
    glow: 'shadow-cyan-500/25',
  },
  {
    color: '#f59e0b',
    bgBadge: 'bg-amber-500/15',
    borderBadge: 'border-amber-500/30',
    textBadge: 'text-amber-800 dark:text-amber-300',
    bar: 'bg-amber-500',
    glow: 'shadow-amber-500/25',
  },
  {
    color: '#a855f7',
    bgBadge: 'bg-purple-500/15',
    borderBadge: 'border-purple-500/30',
    textBadge: 'text-purple-700 dark:text-purple-300',
    bar: 'bg-purple-500',
    glow: 'shadow-purple-500/25',
  },
  {
    color: '#10b981',
    bgBadge: 'bg-emerald-500/15',
    borderBadge: 'border-emerald-500/30',
    textBadge: 'text-emerald-700 dark:text-emerald-300',
    bar: 'bg-emerald-500',
    glow: 'shadow-emerald-500/25',
  },
  {
    color: '#3b82f6',
    bgBadge: 'bg-blue-500/15',
    borderBadge: 'border-blue-500/30',
    textBadge: 'text-blue-700 dark:text-blue-300',
    bar: 'bg-blue-500',
    glow: 'shadow-blue-500/25',
  },
  {
    color: '#6366f1',
    bgBadge: 'bg-indigo-500/15',
    borderBadge: 'border-indigo-500/30',
    textBadge: 'text-indigo-700 dark:text-indigo-300',
    bar: 'bg-indigo-500',
    glow: 'shadow-indigo-500/25',
  },
  {
    color: '#ec4899',
    bgBadge: 'bg-pink-500/15',
    borderBadge: 'border-pink-500/30',
    textBadge: 'text-pink-700 dark:text-pink-300',
    bar: 'bg-pink-500',
    glow: 'shadow-pink-500/25',
  },
];

export function TraceWaterfall({ tree }: TraceWaterfallProps) {
  // Filter query state
  const [filterQuery, setFilterQuery] = useState('');
  const [showErrorsOnly, setShowErrorsOnly] = useState(false);

  // State for expanded node IDs (default: all expanded)
  const [expandedSpanIds, setExpandedSpanIds] = useState<Set<string>>(() => {
    const allIds = new Set<string>();
    const collect = (nodes: SpanTreeNode[]) => {
      for (const n of nodes) {
        allIds.add(n.spanId);
        if (n.children && n.children.length > 0) {
          collect(n.children);
        }
      }
    };
    collect(tree.rootNodes || []);
    return allIds;
  });

  const [selectedSpan, setSelectedSpan] = useState<SpanTreeNode | null>(null);

  // Re-expand all spans and reset span drawer/filters whenever a different trace is loaded
  useEffect(() => {
    const allIds = new Set<string>();
    const collect = (nodes: SpanTreeNode[]) => {
      for (const n of nodes) {
        allIds.add(n.spanId);
        if (n.children && n.children.length > 0) {
          collect(n.children);
        }
      }
    };
    collect(tree.rootNodes || []);
    setExpandedSpanIds(allIds);
    setSelectedSpan(null);
    setFilterQuery('');
    setShowErrorsOnly(false);
  }, [tree.traceId, tree.rootNodes]);

  // Critical failure path IDs
  const rootCauseSpanId = tree.criticalPath?.rootFailingSpan?.spanId;
  const criticalPathSpanIds = useMemo(() => {
    const set = new Set<string>();
    if (tree.criticalPath?.path) {
      for (const s of tree.criticalPath.path) {
        set.add(s.spanId);
      }
    }
    return set;
  }, [tree.criticalPath]);

  // Determine earliest start time reference
  const earliestTimeMs = useMemo(() => {
    let minTime = Infinity;
    const scan = (nodes: SpanTreeNode[]) => {
      for (const n of nodes) {
        const t = new Date(n.startTime).getTime();
        if (!isNaN(t) && t < minTime) minTime = t;
        if (n.children) scan(n.children);
      }
    };
    scan(tree.rootNodes || []);
    return minTime === Infinity ? 0 : minTime;
  }, [tree.rootNodes]);

  const totalDurationMs = Math.max(tree.durationMs || 1, 1);

  // Build deterministic service color map
  const servicePalettes = useMemo(() => {
    const map: Record<string, ServicePalette> = {};
    (tree.services || []).forEach((s, idx) => {
      map[s] = SERVICE_PALETTES[idx % SERVICE_PALETTES.length];
    });
    return map;
  }, [tree.services]);

  // Flatten the tree with guide-line metadata
  const flattenedSpans = useMemo(() => {
    const items: FlattenedSpanItem[] = [];

    const traverse = (
      nodes: SpanTreeNode[],
      depth = 0,
      ancestorGuideLines: boolean[] = [],
    ) => {
      nodes.forEach((node, index) => {
        const isLastChild = index === nodes.length - 1;
        const nodeTime = new Date(node.startTime).getTime();
        const offsetMs =
          !isNaN(nodeTime) && earliestTimeMs > 0
            ? Math.max(0, nodeTime - earliestTimeMs)
            : 0;

        const leftPct = Math.min((offsetMs / totalDurationMs) * 100, 98);
        const rawWidthPct = (node.durationMs / totalDurationMs) * 100;
        const widthPct = Math.min(Math.max(rawWidthPct, 1.2), 100 - leftPct);

        const hasChildren = Boolean(node.children && node.children.length > 0);
        const isExpanded = expandedSpanIds.has(node.spanId);
        const isRootCause = node.spanId === rootCauseSpanId;
        const isOnCriticalPath = criticalPathSpanIds.has(node.spanId);

        // Self-time calculation
        const childrenDuration = (node.children || []).reduce(
          (acc, c) => acc + (c.durationMs || 0),
          0,
        );
        const selfTimeMs = Math.max(0, node.durationMs - childrenDuration);

        // Check search & error filters
        const matchesQuery =
          !filterQuery.trim() ||
          node.serviceName.toLowerCase().includes(filterQuery.toLowerCase()) ||
          node.name.toLowerCase().includes(filterQuery.toLowerCase()) ||
          node.spanId.toLowerCase().includes(filterQuery.toLowerCase());

        const matchesError = !showErrorsOnly || node.statusCode === 'ERROR' || node.isFailing;

        if (matchesQuery && matchesError) {
          items.push({
            node,
            depth,
            hasChildren,
            isExpanded,
            offsetMs,
            durationMs: node.durationMs,
            selfTimeMs,
            leftPct,
            widthPct,
            isRootCause,
            isOnCriticalPath,
            ancestorGuideLines,
            isLastChild,
          });
        }

        if (hasChildren && isExpanded) {
          traverse(node.children, depth + 1, [
            ...ancestorGuideLines,
            !isLastChild,
          ]);
        }
      });
    };

    traverse(tree.rootNodes || []);
    return items;
  }, [
    tree.rootNodes,
    expandedSpanIds,
    earliestTimeMs,
    totalDurationMs,
    rootCauseSpanId,
    criticalPathSpanIds,
    filterQuery,
    showErrorsOnly,
  ]);

  const toggleExpand = (spanId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedSpanIds((prev) => {
      const next = new Set(prev);
      if (next.has(spanId)) {
        next.delete(spanId);
      } else {
        next.add(spanId);
      }
      return next;
    });
  };

  const expandAll = () => {
    const allIds = new Set<string>();
    const collect = (nodes: SpanTreeNode[]) => {
      for (const n of nodes) {
        allIds.add(n.spanId);
        if (n.children) collect(n.children);
      }
    };
    collect(tree.rootNodes || []);
    setExpandedSpanIds(allIds);
  };

  const collapseAll = () => {
    setExpandedSpanIds(new Set());
  };

  return (
    <TooltipProvider delayDuration={0}>
      <div className="space-y-4">
        {/* Critical Failure Path Banner */}
        {tree.criticalPath?.hasFailure && (
          <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 sm:p-5 backdrop-blur-[2px] specular-card-subtle animate-in fade-in-0 duration-200">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-destructive/20 border border-destructive/40 text-destructive shrink-0">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-foreground text-sm tracking-tight">
                      Critical Failure Path Synthesized
                    </span>
                    <Badge variant="p1" size="xs">
                      {tree.criticalPath.failureType}
                    </Badge>
                  </div>
                  <p className="text-xs text-destructive/90 mt-1 leading-relaxed">
                    Root failing span:{' '}
                    <span className="font-mono font-bold text-foreground">
                      [{tree.criticalPath.rootFailingSpan?.serviceName}]{' '}
                      {tree.criticalPath.rootFailingSpan?.name}
                    </span>{' '}
                    propagated through {tree.criticalPath.path.length} microservice hops.
                  </p>
                  {tree.criticalPath.errorMessage && (
                    <div className="mt-2 text-xs font-mono text-destructive bg-destructive/10 border border-destructive/25 px-3 py-1.5 rounded-lg max-w-2xl break-all">
                      {tree.criticalPath.errorMessage}
                    </div>
                  )}
                </div>
              </div>

              {tree.criticalPath.rootFailingSpan && (
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => setSelectedSpan(tree.criticalPath.rootFailingSpan)}
                  className="self-start sm:self-center shrink-0"
                >
                  Inspect Root Cause
                </Button>
              )}
            </div>
          </div>
        )}

        {/* Toolbar & Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-1">
          {/* Left stats & filter input */}
          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
              <input
                type="text"
                placeholder="Filter spans..."
                value={filterQuery}
                onChange={(e) => setFilterQuery(e.target.value)}
                className="h-8 w-48 sm:w-60 rounded-lg bg-card border border-border pl-8 pr-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary font-sans transition-colors"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowErrorsOnly(!showErrorsOnly)}
              className={cn(
                'flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs font-medium border transition-colors select-none',
                showErrorsOnly
                  ? 'bg-destructive/20 text-destructive border-destructive/40 font-semibold'
                  : 'bg-card text-muted-foreground border-border hover:text-foreground',
              )}
            >
              <AlertTriangle className="h-3 w-3" />
              <span>Errors Only</span>
            </button>

            <span className="hidden lg:inline text-border">|</span>

            <span className="hidden sm:inline font-mono text-[11px]">
              <strong className="text-foreground">{flattenedSpans.length}</strong> / {tree.totalSpans} Spans
            </span>
            <span className="hidden sm:inline text-border">•</span>
            <span className="hidden sm:inline font-mono text-[11px]">
              Duration: <strong className="text-foreground">{formatMs(tree.durationMs)}</strong>
            </span>
          </div>

          {/* Right Expand/Collapse actions */}
          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="xs"
              onClick={expandAll}
              className="h-7 px-2.5 text-xs"
            >
              Expand All
            </Button>
            <Button
              variant="outline"
              size="xs"
              onClick={collapseAll}
              className="h-7 px-2.5 text-xs"
            >
              Collapse All
            </Button>
          </div>
        </div>

        {/* Main Gantt Waterfall Card */}
        <div className="rounded-xl border border-border bg-card overflow-hidden shadow-2xl specular-card">
          {/* Header Scale Ruler */}
          <div className="grid grid-cols-12 border-b border-border bg-muted/30 text-[11px] font-mono text-muted-foreground select-none">
            {/* Left Column: Tree Hierarchy */}
            <div className="col-span-12 md:col-span-5 px-4 py-2.5 font-semibold text-foreground/80 border-r border-border flex items-center justify-between">
              <span>SPAN HIERARCHY</span>
              <span className="text-[10px] text-muted-foreground font-normal">DURATION</span>
            </div>

            {/* Right Column: Timeline Milliseconds */}
            <div className="hidden md:flex col-span-7 items-center justify-between px-4 py-2.5 relative text-[10px]">
              <span>0 ms</span>
              <span>{formatMs(totalDurationMs * 0.25)}</span>
              <span>{formatMs(totalDurationMs * 0.5)}</span>
              <span>{formatMs(totalDurationMs * 0.75)}</span>
              <span className="text-primary font-bold">{formatMs(totalDurationMs)}</span>
            </div>
          </div>

          {/* Span Rows */}
          <div className="divide-y divide-border/40 relative">
            {flattenedSpans.map((item) => {
              const {
                node,
                depth,
                hasChildren,
                isExpanded,
                offsetMs,
                durationMs,
                selfTimeMs,
                leftPct,
                widthPct,
                isRootCause,
                isOnCriticalPath,
                ancestorGuideLines,
                isLastChild,
              } = item;

              const isError = node.statusCode === 'ERROR' || node.isFailing;
              const isSlow = node.durationMs > 500;
              const palette =
                servicePalettes[node.serviceName] || SERVICE_PALETTES[0];

              return (
                <div
                  key={node.spanId}
                  onClick={() => setSelectedSpan(node)}
                  className={cn(
                    'grid grid-cols-12 group cursor-pointer transition-colors hover:bg-accent/40',
                    isRootCause && 'bg-destructive/[0.08] hover:bg-destructive/[0.12]',
                    !isRootCause && isOnCriticalPath && 'bg-amber-500/[0.04] hover:bg-amber-500/[0.08]',
                  )}
                >
                  {/* Left Column: Tree Node with VS Code Guide Lines */}
                  <div className="col-span-12 md:col-span-5 py-2 px-3 md:border-r border-border/80 flex flex-col justify-center gap-1.5 overflow-hidden relative">
                    <div className="flex items-center justify-between gap-2 min-w-0">
                    <div className="flex items-center min-w-0 relative flex-1">
                      {/* VS Code Tree Guide Lines Indentation Slots (capped at 6 levels so label stays readable) */}
                      <div className="flex items-center shrink-0">
                        {Array.from({ length: Math.min(depth, 6) }).map((_, levelIdx) => {
                          const hasVerticalLine = ancestorGuideLines[levelIdx];
                          const isImmediateParent = levelIdx === depth - 1;

                          return (
                            <div
                              key={levelIdx}
                              className="relative w-5 h-7 shrink-0"
                            >
                              {/* Ancestor vertical continuation line */}
                              {!isImmediateParent && hasVerticalLine && (
                                <div className="absolute left-[9px] top-0 bottom-0 w-px bg-border/80" />
                              )}

                              {/* Immediate connector: elbow branch ├─ or └─ */}
                              {isImmediateParent && (
                                <>
                                  {/* Top half vertical line */}
                                  <div className="absolute left-[9px] top-0 h-1/2 w-px bg-border/80" />
                                  {/* Bottom half vertical line (only if not last child) */}
                                  {!isLastChild && (
                                    <div className="absolute left-[9px] top-1/2 bottom-0 w-px bg-border/80" />
                                  )}
                                  {/* Horizontal elbow prong */}
                                  <div className="absolute left-[9px] top-1/2 w-2.5 h-px bg-border/80" />
                                </>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {/* Expand/Collapse Chevron Button */}
                      <div className="w-5 h-5 flex items-center justify-center shrink-0 mr-1">
                        {hasChildren ? (
                          <button
                            onClick={(e) => toggleExpand(node.spanId, e)}
                            className="p-0.5 rounded text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
                            aria-label={isExpanded ? 'Collapse span' : 'Expand span'}
                          >
                            {isExpanded ? (
                              <ChevronDown className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5" />
                            )}
                          </button>
                        ) : (
                          <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/30 ml-1.5" />
                        )}
                      </div>

                      {/* Chromatic Service Badge */}
                      <span
                        className={cn(
                          'shrink-0 text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded border truncate max-w-[100px] mr-2 select-none',
                          palette.bgBadge,
                          palette.borderBadge,
                          palette.textBadge,
                        )}
                      >
                        {node.serviceName}
                      </span>

                      {/* Span Name */}
                      <span className="text-xs font-medium text-foreground/90 truncate group-hover:text-foreground transition-colors mr-2">
                        {node.name}
                      </span>

                      {/* Critical Path Alerts */}
                      {isRootCause && (
                        <Badge variant="p1" size="xs" className="shrink-0">
                          🚨 ROOT CAUSE
                        </Badge>
                      )}
                      {!isRootCause && isOnCriticalPath && (
                        <Badge variant="warning" size="xs" className="shrink-0">
                          ⚠️ ON PATH
                        </Badge>
                      )}
                    </div>

                    {/* Span Duration Text */}
                    <span
                      className={cn(
                        'text-xs font-mono font-semibold shrink-0 ml-2 tabular-nums',
                        isError
                          ? 'text-destructive'
                          : isSlow
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-muted-foreground group-hover:text-foreground',
                      )}
                    >
                      {formatMs(node.durationMs)}
                    </span>
                    </div>

                    {/* Compact Mobile Gantt Indicator */}
                    <div className="md:hidden h-1.5 w-full rounded-full bg-secondary/80 overflow-hidden relative">
                      <div
                        className={cn(
                          'absolute top-0 bottom-0 rounded-full',
                          isError ? 'bg-destructive' : palette.bar,
                        )}
                        style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                      />
                    </div>
                  </div>

                  {/* Right Column: Gantt Timeline Bar with Tooltip */}
                  <div className="hidden md:flex col-span-7 items-center px-4 py-2 relative">
                    {/* Vertical Background Gridlines (25%, 50%, 75%) */}
                    <div className="absolute inset-y-0 left-[25%] w-px border-r border-border/30 pointer-events-none" />
                    <div className="absolute inset-y-0 left-[50%] w-px border-r border-border/30 pointer-events-none" />
                    <div className="absolute inset-y-0 left-[75%] w-px border-r border-border/30 pointer-events-none" />

                    {/* Gantt Bar Container with Instant Tooltip */}
                    <div className="w-full relative h-6 flex items-center">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <div
                            className={cn(
                              'absolute h-[18px] min-w-[6px] rounded-md shadow-sm transition-all duration-150 group-hover:h-[22px] flex items-center px-1.5 select-none',
                              isError
                                ? 'bg-destructive shadow-destructive/25 border border-rose-400/50 animate-pulse'
                                : cn(palette.bar, palette.glow, 'border border-white/20'),
                            )}
                            style={{
                              left: `${leftPct}%`,
                              width: `${widthPct}%`,
                            }}
                          >
                            {widthPct > 7 && (
                              <span className="text-[10px] font-mono text-white font-semibold truncate drop-shadow-sm tabular-nums">
                                {formatMs(node.durationMs)}
                              </span>
                            )}
                          </div>
                        </TooltipTrigger>
                        <TooltipContent
                          side="top"
                          align="center"
                          className="w-72 p-3 bg-popover border border-border shadow-2xl rounded-xl space-y-2 text-xs specular-card"
                        >
                          {/* Tooltip Header */}
                          <div className="flex items-center justify-between border-b border-border/80 pb-2">
                            <div className="flex items-center gap-1.5">
                              <span
                                className="w-2 h-2 rounded-full"
                                style={{ backgroundColor: palette.color }}
                              />
                              <span className="font-bold text-foreground">
                                {node.serviceName}
                              </span>
                            </div>
                            <span
                              className={cn(
                                'text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded border',
                                isError
                                  ? 'bg-destructive/15 text-destructive border-destructive/30'
                                  : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30',
                              )}
                            >
                              {node.statusCode}
                            </span>
                          </div>

                          {/* Span Name */}
                          <div className="font-mono text-xs text-foreground/90 font-medium truncate">
                            {node.name}
                          </div>

                          {/* Timing Grid: Total vs Self-Time */}
                          <div className="grid grid-cols-2 gap-2 p-2 rounded-lg bg-secondary/50 border border-border/60 text-[11px] font-mono">
                            <div>
                              <div className="text-[10px] text-muted-foreground uppercase">
                                Total Duration
                              </div>
                              <div className="font-bold text-foreground">
                                {formatMs(durationMs)}
                              </div>
                            </div>
                            <div>
                              <div className="text-[10px] text-muted-foreground uppercase">
                                Self Time
                              </div>
                              <div className="font-bold text-primary">
                                {formatMs(selfTimeMs)}
                              </div>
                            </div>
                            <div>
                              <div className="text-[10px] text-muted-foreground uppercase">
                                Start Offset
                              </div>
                              <div className="text-muted-foreground">
                                +{formatMs(offsetMs)}
                              </div>
                            </div>
                            <div>
                              <div className="text-[10px] text-muted-foreground uppercase">
                                Children
                              </div>
                              <div className="text-muted-foreground">
                                {node.children?.length || 0} spans
                              </div>
                            </div>
                          </div>

                          {/* Quick Attribute Hint */}
                          {node.attributes['http.route'] && (
                            <div className="text-[11px] font-mono text-cyan-700 dark:text-cyan-300 truncate">
                              Route: {node.attributes['http.route']}
                            </div>
                          )}
                          {node.attributes['db.statement'] && (
                            <div className="text-[10px] font-mono text-amber-700 dark:text-amber-300 truncate">
                              SQL: {node.attributes['db.statement']}
                            </div>
                          )}
                          {node.statusMessage && (
                            <div className="text-[11px] text-destructive font-mono truncate">
                              Error: {node.statusMessage}
                            </div>
                          )}

                          <div className="text-[10px] text-muted-foreground pt-1 border-t border-border/60 flex justify-between">
                            <span>Kind: {node.kind || 'INTERNAL'}</span>
                            <span className="text-primary font-medium">Click to inspect</span>
                          </div>
                        </TooltipContent>
                      </Tooltip>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Detailed Inspector Drawer */}
        <SpanDrawer
          span={selectedSpan}
          traceDurationMs={tree.durationMs}
          criticalPath={tree.criticalPath}
          isOpen={Boolean(selectedSpan)}
          onClose={() => setSelectedSpan(null)}
        />
      </div>
    </TooltipProvider>
  );
}
