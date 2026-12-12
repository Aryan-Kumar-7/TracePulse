'use client';

import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDownUp,
  ArrowLeftRight,
  Check,
  Copy,
  Database,
  Maximize2,
  Network,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import type { ServiceMapResponse } from '@/lib/types';
import { cn, formatPercent } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/card';
import { ServiceMapCanvas } from '@/components/topology/ServiceMapCanvas';
import { TopologyInspector } from '@/components/topology/TopologyInspector';
import type { LayoutDirection } from '@/components/topology/topology-layout';

type TimeRange = '5m' | '15m' | '1h' | '24h';

function getMinutesForRange(range: TimeRange): number {
  switch (range) {
    case '5m':
      return 5;
    case '15m':
      return 15;
    case '1h':
      return 60;
    case '24h':
      return 1440;
  }
}

function ServiceMapContent() {
  const { activeProject, isLoading: authLoading } = useAuth();

  const [timeRange, setTimeRange] = useState<TimeRange>('15m');
  const [includeExternal, setIncludeExternal] = useState<boolean>(true);
  const [direction, setDirection] = useState<LayoutDirection>('LR');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [autoRefresh, setAutoRefresh] = useState<boolean>(true);
  const [layoutNonce, setLayoutNonce] = useState<number>(0);

  const [topology, setTopology] = useState<ServiceMapResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [copiedCmd, setCopiedCmd] = useState(false);

  const requestSeqRef = useRef(0);
  const prevProjectIdRef = useRef<string | undefined>(activeProject?.id);

  // Clear selection & stale topology immediately when switching active project
  useEffect(() => {
    if (
      prevProjectIdRef.current !== undefined &&
      prevProjectIdRef.current !== activeProject?.id
    ) {
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
      setTopology(null);
      setError(null);
      setIsLoading(true);
    }
    prevProjectIdRef.current = activeProject?.id;
  }, [activeProject?.id]);

  const fetchTopology = useCallback(
    async (isManual = false) => {
      if (authLoading) return;
      const seq = ++requestSeqRef.current;

      if (!activeProject?.id) {
        setTopology(null);
        setIsLoading(false);
        setIsRefreshing(false);
        return;
      }

      try {
        if (isManual) setIsRefreshing(true);
        setError(null);
        const res = await api.getTopology({
          minutes: getMinutesForRange(timeRange),
          projectId: activeProject.id,
          includeExternal,
        });
        if (requestSeqRef.current !== seq) return;
        setTopology(res);
      } catch (err: any) {
        if (requestSeqRef.current !== seq) return;
        setError(err?.message || 'Failed to load service dependency map.');
      } finally {
        if (requestSeqRef.current === seq) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [authLoading, activeProject?.id, timeRange, includeExternal],
  );

  useEffect(() => {
    fetchTopology();
  }, [fetchTopology]);

  useEffect(() => {
    if (!autoRefresh || authLoading) return;
    const interval = setInterval(() => {
      fetchTopology(false);
    }, 15000);
    return () => clearInterval(interval);
  }, [autoRefresh, authLoading, fetchTopology]);

  const nodes = topology?.nodes || [];
  const edges = topology?.edges || [];
  const summary = topology?.summary;

  const selectedNode = nodes.find((n) => n.id === selectedNodeId) || null;
  const selectedEdge = edges.find((e) => e.id === selectedEdgeId) || null;

  const handleCopySim = () => {
    navigator.clipboard.writeText('pnpm simulate:chaos --duration 15 --rps 8');
    setCopiedCmd(true);
    setTimeout(() => setCopiedCmd(false), 2000);
  };

  return (
    <div className="flex flex-col min-h-[calc(100vh-3.5rem)] lg:h-[calc(100vh-3.5rem)] bg-background text-foreground lg:overflow-hidden">
      {/* Compact Single-Row Control Bar */}
      <div className="border-b border-border/80 bg-card/70 backdrop-blur-md px-4 sm:px-5 py-2.5 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Left: Title + Compact Live KPI Strip */}
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/12 border border-primary/25 text-primary">
                <Network className="h-3.5 w-3.5" />
              </div>
              <div>
                <h1 className="text-sm font-bold tracking-tight text-foreground leading-none">
                  Service Map
                </h1>
                <span className="text-[10px] text-muted-foreground font-mono">
                  OTel Dependency Graph
                </span>
              </div>
            </div>

            {summary && summary.totalNodes > 0 && (
              <div className="hidden xl:flex items-center gap-1.5 pl-3 border-l border-border/70 text-[11px] font-mono tabular-nums">
                <span className="rounded-md bg-secondary/70 border border-border/70 px-2 py-0.5 text-foreground">
                  {summary.totalNodes} nodes
                </span>
                <span className="rounded-md bg-secondary/70 border border-border/70 px-2 py-0.5 text-foreground">
                  {summary.totalEdges} edges
                </span>
                <span className="rounded-md bg-secondary/70 border border-border/70 px-2 py-0.5 text-foreground">
                  {summary.totalRpm.toFixed(0)} rpm
                </span>
                <span
                  className={cn(
                    'rounded-md border px-2 py-0.5 font-semibold',
                    summary.breachCount > 0
                      ? 'border-rose-500/35 bg-rose-500/12 text-rose-600 dark:text-rose-400'
                      : 'border-emerald-500/35 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400',
                  )}
                >
                  {summary.breachCount > 0
                    ? `${summary.breachCount} breached`
                    : `${formatPercent(summary.globalErrorRate)} err`}
                </span>
              </div>
            )}
          </div>

          {/* Right: Search, Time Window, Toggles */}
          <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
            {/* Search Node Filter */}
            <div className="relative flex-1 sm:flex-initial min-w-[140px]">
              <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter service..."
                className="h-7 w-full sm:w-40 rounded-lg border border-border bg-secondary/60 pl-7 pr-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>

            {/* Time Range Selector */}
            <div className="flex items-center rounded-lg bg-secondary/80 p-0.5 border border-border/60 text-[11px] font-mono">
              {(['5m', '15m', '1h', '24h'] as const).map((tr) => (
                <button
                  key={tr}
                  onClick={() => setTimeRange(tr)}
                  className={cn(
                    'px-2 py-1 rounded-md transition-colors',
                    timeRange === tr
                      ? 'bg-card text-foreground font-semibold shadow-sm border border-border/80'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {tr}
                </button>
              ))}
            </div>

            {/* Toggle Virtual DB & External Nodes */}
            <Button
              variant={includeExternal ? 'primary' : 'outline'}
              size="xs"
              className="h-7"
              onClick={() => setIncludeExternal((v) => !v)}
              title="Show or hide virtual database, cache, queue, and external dependency nodes"
            >
              <Database className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">DB & External</span>
            </Button>

            {/* Layout Direction Toggle */}
            <Button
              variant="outline"
              size="xs"
              className="h-7 font-mono"
              onClick={() => setDirection((d) => (d === 'LR' ? 'TB' : 'LR'))}
              title={`Switch layout to ${direction === 'LR' ? 'Top-to-Bottom' : 'Left-to-Right'}`}
            >
              {direction === 'LR' ? (
                <ArrowLeftRight className="h-3.5 w-3.5" />
              ) : (
                <ArrowDownUp className="h-3.5 w-3.5" />
              )}
              <span className="hidden sm:inline">{direction}</span>
            </Button>

            {/* Fit Layout */}
            <Button
              variant="outline"
              size="xs"
              className="h-7"
              onClick={() => setLayoutNonce((n) => n + 1)}
              title="Reset DAG layout and fit to viewport"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Fit</span>
            </Button>

            {/* Live Polling Toggle */}
            <Button
              variant="outline"
              size="xs"
              className="h-7"
              onClick={() => setAutoRefresh((v) => !v)}
              title={autoRefresh ? 'Pause 15s auto-refresh' : 'Resume 15s auto-refresh'}
            >
              {autoRefresh ? (
                <>
                  <Pause className="h-3 w-3 text-emerald-500" />
                  <span className="hidden md:inline">Live</span>
                </>
              ) : (
                <>
                  <Play className="h-3 w-3 text-muted-foreground" />
                  <span className="hidden md:inline">Paused</span>
                </>
              )}
            </Button>

            {/* Manual Refresh */}
            <Button
              variant="outline"
              size="icon-sm"
              className="h-7 w-7"
              onClick={() => fetchTopology(true)}
              disabled={isRefreshing}
              title="Refresh topology now"
              aria-label="Refresh topology"
            >
              <RefreshCw
                className={cn('h-3.5 w-3.5', isRefreshing && 'animate-spin')}
              />
            </Button>
          </div>
        </div>
      </div>

      {/* Main Workspace: Full-Bleed Interactive Graph + Optional Side Inspector */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 relative">
        <div className="flex-1 min-h-[520px] relative bg-background">
          {error && (
            <div className="absolute top-3 left-3 right-3 z-20 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-600 dark:text-rose-400 flex items-center gap-2 backdrop-blur-md">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {isLoading || authLoading ? (
            <div className="h-full flex items-center justify-center">
              <div className="flex flex-col items-center gap-3 text-xs text-muted-foreground">
                <RefreshCw className="h-6 w-6 animate-spin text-primary" />
                <span>Aggregating ClickHouse span topology...</span>
              </div>
            </div>
          ) : nodes.length === 0 ? (
            <div className="h-full flex items-center justify-center p-6">
              <Card className="max-w-lg w-full p-6 sm:p-8 specular-card text-center space-y-4">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 border border-primary/20 text-primary">
                  <Radio className="h-5 w-5 animate-pulse" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-foreground">
                    No Service Topology in Window ({timeRange})
                  </h2>
                  <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                    No OpenTelemetry spans were recorded in ClickHouse for the selected window. Start sending spans or run the traffic simulator to visualize your architecture.
                  </p>
                </div>
                <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-secondary/50 px-3 py-2 text-xs font-mono min-w-0">
                  <div className="min-w-0 flex-1 overflow-x-auto text-left">
                    <code className="whitespace-nowrap text-foreground">
                      pnpm simulate:chaos --duration 15 --rps 8
                    </code>
                  </div>
                  <Button variant="outline" size="xs" onClick={handleCopySim} className="shrink-0">
                    {copiedCmd ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-500" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        Copy
                      </>
                    )}
                  </Button>
                </div>
              </Card>
            </div>
          ) : (
            <ServiceMapCanvas
              nodes={nodes}
              edges={edges}
              direction={direction}
              searchQuery={searchQuery}
              selectedNodeId={selectedNodeId}
              selectedEdgeId={selectedEdgeId}
              layoutNonce={layoutNonce}
              onSelectNode={setSelectedNodeId}
              onSelectEdge={setSelectedEdgeId}
            />
          )}
        </div>

        {(selectedNode || selectedEdge) && (
          <TopologyInspector
            selectedNode={selectedNode}
            selectedEdge={selectedEdge}
            allNodes={nodes}
            allEdges={edges}
            projectId={activeProject?.id}
            onSelectNode={(nodeId) => {
              setSelectedEdgeId(null);
              setSelectedNodeId(nodeId);
            }}
            onClose={() => {
              setSelectedNodeId(null);
              setSelectedEdgeId(null);
            }}
          />
        )}
      </div>
    </div>
  );
}

export default function ServiceMapPage() {
  return (
    <Suspense
      fallback={
        <div className="h-[calc(100vh-3.5rem)] flex items-center justify-center bg-background text-xs text-muted-foreground">
          Loading Service Dependency Map...
        </div>
      }
    >
      <ServiceMapContent />
    </Suspense>
  );
}
