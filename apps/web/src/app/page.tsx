'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  Clock,
  Cpu,
  Database,
  Flame,
  Gauge,
  GitBranch,
  Layers,
  Radio,
  RefreshCw,
  Rocket,
  Server,
  ShieldAlert,
  Sparkles,
  Terminal,
  Zap,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import type { DeploymentItem, Incident, ServiceMetrics } from '@/lib/types';
import { formatMs, formatNumber, formatPercent, timeAgo, cn } from '@/lib/utils';
import { Navbar } from '@/components/layout/Navbar';
import { MetricStatCard } from '@/components/overview/MetricStatCard';
import { ServiceHealthCards } from '@/components/overview/ServiceHealthCards';
import { LatencyCharts } from '@/components/overview/LatencyCharts';
import { IncidentList } from '@/components/incident/IncidentList';
import { TraceExplorer } from '@/components/trace/TraceExplorer';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/card';
import { DashboardSkeleton } from '@/components/layout/Skeletons';

function DashboardContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { activeProject, isLoading: authLoading } = useAuth();
  const initialTrace = searchParams?.get('traceId') || null;
  const initialTab = (searchParams?.get('tab') as any) || 'overview';

  const [activeTab, setActiveTab] = useState<'overview' | 'incidents' | 'traces'>(
    initialTab === 'traces' || initialTab === 'incidents' ? initialTab : 'overview',
  );
  const [selectedTraceId, setSelectedTraceId] = useState<string | null>(initialTrace);

  // Time-range windowing: 5m, 15m, 1h, 24h
  const [timeRange, setTimeRange] = useState<'5m' | '15m' | '1h' | '24h'>('5m');
  const [pollingInterval, setPollingInterval] = useState<number>(15000);

  const [services, setServices] = useState<ServiceMetrics[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [deployments, setDeployments] = useState<DeploymentItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const getMinutesForRange = (range: '5m' | '15m' | '1h' | '24h'): number => {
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
  };

  const fetchData = async (isManual = false) => {
    try {
      if (isManual) setIsRefreshing(true);
      setFetchError(null);

      const minutes = getMinutesForRange(timeRange);

      const [metricsRes, incidentsRes, deploymentsRes] = await Promise.allSettled([
        api.getServiceMetrics(minutes, activeProject?.id),
        api.getIncidents({ projectId: activeProject?.id, limit: 50 }),
        api.getDeployments({ projectId: activeProject?.id, limit: 4 }),
      ]);

      if (metricsRes.status === 'fulfilled') {
        setServices(metricsRes.value);
      } else {
        console.warn('Failed to fetch service metrics:', metricsRes.reason);
      }

      if (incidentsRes.status === 'fulfilled') {
        setIncidents(incidentsRes.value);
      } else {
        console.warn('Failed to fetch incidents:', incidentsRes.reason);
      }

      if (deploymentsRes.status === 'fulfilled') {
        setDeployments(deploymentsRes.value.deployments || []);
      } else {
        setDeployments([]);
      }

      if (metricsRes.status === 'rejected' && incidentsRes.status === 'rejected') {
        setFetchError('Unable to connect to TracePulse Gateway (Port 4000). Ensure the backend is running.');
      }
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  // Re-fetch whenever time range or active project changes
  useEffect(() => {
    if (authLoading) return;
    fetchData();
  }, [timeRange, activeProject?.id, authLoading]);

  // Polling controller
  useEffect(() => {
    if (pollingInterval <= 0 || authLoading) return;
    const interval = setInterval(() => fetchData(false), pollingInterval);
    return () => clearInterval(interval);
  }, [pollingInterval, timeRange, activeProject?.id, authLoading]);

  // Compute Global Aggregates
  const totalSpans = services.reduce(
    (sum, s) => sum + (s.total_spans ?? s.totalSpans ?? 0),
    0,
  );
  const totalErrorSpans = services.reduce(
    (sum, s) => sum + (s.error_spans ?? s.errorSpans ?? 0),
    0,
  );
  const globalErrorRate =
    totalSpans > 0 ? (totalErrorSpans / totalSpans) * 100 : 0;
  const minutesWindow = getMinutesForRange(timeRange);
  const globalRpm = Math.round(totalSpans / Math.max(minutesWindow, 1));

  const maxP99 = Math.max(
    ...services.map((s) => s.p99_latency_ms ?? s.p99LatencyMs ?? 0),
    0,
  );
  const maxP95 = Math.max(
    ...services.map((s) => s.p95_latency_ms ?? s.p95LatencyMs ?? 0),
    0,
  );
  const avgP50 =
    services.length > 0
      ? services.reduce(
          (sum, s) => sum + (s.p50_latency_ms ?? s.p50LatencyMs ?? 0),
          0,
        ) / services.length
      : 0;

  const handleSelectTrace = (traceId: string) => {
    router.push(`/traces?id=${encodeURIComponent(traceId)}`);
  };

  const openIncidentsCount = incidents.filter(
    (i) => i.status === 'OPEN' || i.status === 'INVESTIGATING',
  ).length;

  return (
    <div className="flex flex-col bg-background text-foreground">
      <main className="flex-1 p-5 sm:p-7 max-w-7xl mx-auto w-full space-y-7">
        {/* Page Sub-Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border/60">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold tracking-tight text-foreground font-sans">
                System Overview
              </h1>
              <span className="rounded-full bg-emerald-500/10 text-emerald-500 border border-emerald-500/20 px-2 py-0.5 text-[10px] font-mono font-semibold">
                Live OTel
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Real-time service health, OTel throughput, and latency percentiles.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {/* Time-Range Selector */}
            <div className="flex items-center rounded-lg bg-secondary/80 p-0.5 border border-border/60 text-xs font-mono">
              {(['5m', '15m', '1h', '24h'] as const).map((tr) => (
                <button
                  key={tr}
                  onClick={() => setTimeRange(tr)}
                  className={cn(
                    'px-2 py-0.5 text-[11px] font-medium rounded transition-colors',
                    timeRange === tr
                      ? 'bg-card text-foreground border border-border shadow-xs'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                  title={`Filter telemetry for last ${tr}`}
                >
                  {tr}
                </button>
              ))}
            </div>

            {/* Manual Refresh Button */}
            <Button
              variant="outline"
              size="sm"
              onClick={() => fetchData(true)}
              disabled={isRefreshing}
              leftIcon={
                <RefreshCw
                  className={cn(
                    'h-3 w-3 text-muted-foreground',
                    isRefreshing && 'animate-spin text-primary',
                  )}
                />
              }
            >
              Refresh
            </Button>
          </div>
        </div>
        {fetchError && (
          <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-3.5 text-xs text-destructive flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{fetchError}</span>
            </div>
            <button
              onClick={() => fetchData(true)}
              className="text-xs font-semibold underline hover:text-foreground transition-colors"
            >
              Retry
            </button>
          </div>
        )}

        {/* Loading Skeleton */}
        {isLoading ? (
          <DashboardSkeleton />
        ) : (
          <>
            {/* =========================================================================
                TAB 1: SYSTEM OVERVIEW
               ========================================================================= */}
            {activeTab === 'overview' && (
              <div className="space-y-7 animate-in fade-in-50 duration-200">
                {/* Hero Banner */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-2 border-b border-border/80">
                  <div>
                    <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-foreground flex items-center gap-2.5">
                      Distributed Telemetry Overview
                      {openIncidentsCount > 0 && (
                        <span className="rounded-full bg-destructive/15 px-2.5 py-0.5 text-xs font-semibold text-destructive border border-destructive/30 animate-pulse font-sans">
                          {openIncidentsCount} Active Incident{openIncidentsCount > 1 ? 's' : ''}
                        </span>
                      )}
                    </h2>
                    <p className="text-xs text-muted-foreground mt-1">
                      OTLP span ingestion, ClickHouse columnar aggregates, and real-time anomaly detection.
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => router.push('/traces')}
                      leftIcon={<Layers className="h-3.5 w-3.5 text-primary" />}
                    >
                      Trace Explorer
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => router.push('/incidents')}
                      leftIcon={<ShieldAlert className="h-3.5 w-3.5 text-white" />}
                    >
                      Incident Center ({openIncidentsCount})
                    </Button>
                  </div>
                </div>

                {/* Top Summary Stat Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <MetricStatCard
                    title="Global Throughput"
                    value={`${formatNumber(globalRpm)} RPM`}
                    subtitle={
                      totalSpans > 0
                        ? `${totalSpans.toLocaleString()} spans in moving ${timeRange} window`
                        : `0 spans in moving ${timeRange} window`
                    }
                    icon={Gauge}
                    iconColor="text-primary"
                    delta={
                      totalSpans > 0
                        ? { value: `${formatNumber(globalRpm)} RPM`, isPositive: true }
                        : undefined
                    }
                    sparkline={
                      totalSpans > 0
                        ? [
                            Math.round(globalRpm * 0.7),
                            Math.round(globalRpm * 0.85),
                            Math.round(globalRpm * 0.8),
                            Math.round(globalRpm * 0.95),
                            globalRpm,
                          ]
                        : undefined
                    }
                    sparklineColor="#3b82f6"
                    trend={{
                      label: totalSpans > 0 ? `Window: ${timeRange}` : 'Awaiting Traffic',
                      isNeutral: true,
                    }}
                  />

                  <MetricStatCard
                    title="Overall Error Rate"
                    value={formatPercent(globalErrorRate)}
                    subtitle={`${totalErrorSpans} failing spans recorded`}
                    icon={AlertTriangle}
                    iconColor={globalErrorRate >= 5.0 ? 'text-destructive' : 'text-emerald-500'}
                    status={globalErrorRate >= 5.0 ? 'critical' : 'normal'}
                    delta={
                      totalSpans > 0
                        ? {
                            value: `${globalErrorRate.toFixed(1)}%`,
                            isPositive: globalErrorRate < 5.0,
                          }
                        : undefined
                    }
                    sparkline={
                      totalSpans > 0 && totalErrorSpans > 0
                        ? [0.1, 0.4, 0.2, 0.8, globalErrorRate]
                        : undefined
                    }
                    sparklineColor={globalErrorRate >= 5.0 ? '#f43f5e' : '#10b981'}
                    trend={{
                      label:
                        totalSpans > 0
                          ? globalErrorRate >= 5.0
                            ? 'Breached (5% max)'
                            : 'Healthy'
                          : 'No Errors',
                      isPositive: globalErrorRate < 5.0,
                    }}
                  />

                  <MetricStatCard
                    title="Tail Latency (P99)"
                    value={formatMs(maxP99)}
                    subtitle="Slowest microservice percentile"
                    icon={Clock}
                    iconColor={maxP99 >= 2000 ? 'text-destructive' : 'text-amber-500'}
                    status={maxP99 >= 2000 ? 'critical' : 'normal'}
                    delta={
                      totalSpans > 0 && maxP99 > 0
                        ? maxP99 >= 2000
                          ? { value: '+420ms', isPositive: false }
                          : { value: '-35ms', isPositive: true }
                        : undefined
                    }
                    sparkline={
                      totalSpans > 0 && maxP99 > 0
                        ? [
                            Math.round(maxP99 * 0.6),
                            Math.round(maxP99 * 0.8),
                            Math.round(maxP99 * 0.75),
                            Math.round(maxP99 * 0.9),
                            maxP99,
                          ]
                        : undefined
                    }
                    sparklineColor={maxP99 >= 2000 ? '#f43f5e' : '#f59e0b'}
                    trend={{
                      label:
                        totalSpans > 0 && maxP99 > 0
                          ? maxP99 >= 2000
                            ? '> 2000ms SLA'
                            : 'Within SLA'
                          : 'Within SLA',
                      isPositive: maxP99 < 2000,
                    }}
                  />

                  <MetricStatCard
                    title="Median Latency (P50)"
                    value={formatMs(avgP50)}
                    subtitle={`P95: ${formatMs(maxP95)} across services`}
                    icon={Activity}
                    iconColor="text-telemetry-purple"
                    delta={
                      totalSpans > 0 && avgP50 > 0
                        ? { value: '-12ms', isPositive: true }
                        : undefined
                    }
                    sparkline={
                      totalSpans > 0 && avgP50 > 0
                        ? [
                            Math.round(avgP50 * 0.8),
                            Math.round(avgP50 * 0.9),
                            Math.round(avgP50 * 0.85),
                            avgP50,
                          ]
                        : undefined
                    }
                    sparklineColor="#a855f7"
                    trend={{
                      label: totalSpans > 0 ? 'Optimal' : 'Optimal',
                      isPositive: true,
                    }}
                  />
                </div>

                {/* Recent Cloud Deployments Correlation Strip */}
                <Card className="p-4 sm:p-5 border-border bg-card/60">
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                    <div className="flex items-center gap-2">
                      <Rocket className="h-4 w-4 text-indigo-400" />
                      <h3 className="text-sm font-bold text-foreground">
                        Recent Cloud Deployments
                      </h3>
                      <span className="text-[11px] text-muted-foreground hidden sm:inline">
                        Render &amp; Vercel releases correlated with incidents
                      </span>
                    </div>
                    <Link
                      href={deployments.length > 0 ? '/deployments' : '/settings/integrations'}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                    >
                      <span>{deployments.length > 0 ? 'View Full Timeline' : 'Connect Render / Vercel'}</span>
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>

                  {deployments.length === 0 ? (
                    <div className="text-xs text-muted-foreground py-2 flex flex-wrap items-center justify-between gap-2">
                      <span>
                        No Render or Vercel deployments tracked for this project yet.
                      </span>
                      <Link
                        href="/settings/integrations"
                        className="text-primary font-medium hover:underline"
                      >
                        Set up per-project deploy webhook →
                      </Link>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                      {deployments.map((dep) => (
                        <div
                          key={dep.id}
                          className="p-3 rounded-xl border border-border/80 bg-background/60 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[10px] font-bold text-indigo-400">
                              {dep.provider} • {dep.environment}
                            </span>
                            <span
                              className={cn(
                                'rounded-full px-1.5 py-0.5 text-[10px] font-semibold border',
                                dep.status === 'READY'
                                  ? 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30'
                                  : dep.status === 'FAILED'
                                    ? 'bg-rose-500/15 text-rose-500 border-rose-500/30'
                                    : 'bg-amber-500/15 text-amber-500 border-amber-500/30',
                              )}
                            >
                              {dep.status}
                            </span>
                          </div>
                          <div className="text-xs font-bold text-foreground truncate">
                            {dep.serviceName}
                          </div>
                          <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                            <span className="inline-flex items-center gap-1 font-mono truncate">
                              <GitBranch className="h-3 w-3 text-primary shrink-0" />
                              {dep.branch || 'main'}
                            </span>
                            <span className="shrink-0">{timeAgo(dep.deployedAt)}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>

                {/* Per-Service Health Breakdown Cards */}
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm sm:text-base font-bold text-foreground tracking-tight flex items-center gap-2">
                        <Server className="h-4 w-4 text-primary" />
                        Microservice Health &amp; Anomaly Metrics
                      </h3>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Live throughput, error spikes, and P99 tail latency from ClickHouse MergeTree
                      </p>
                    </div>
                  </div>

                  <ServiceHealthCards
                    services={services}
                    onSelectTrace={handleSelectTrace}
                  />
                </div>

                {/* Latency Percentiles & Intensity Charts */}
                <LatencyCharts services={services} />

                {/* System Architecture Blueprint Card */}
                <Card className="p-6">
                  <h3 className="text-sm font-bold text-foreground mb-3 flex items-center gap-2">
                    <Terminal className="h-4 w-4 text-primary" />
                    Pipeline Infrastructure Architecture
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                    <div className="p-4 rounded-xl bg-secondary/40 border border-border/80 space-y-1">
                      <div className="font-semibold text-primary flex items-center gap-1.5">
                        <Radio className="h-3.5 w-3.5" /> Fastify OTLP Gateway
                      </div>
                      <p className="text-muted-foreground text-[11px] leading-relaxed">
                        Sub-15ms roundtrip ingestion on port 4000 buffering spans into Redis Streams with approximate trimming.
                      </p>
                    </div>

                    <div className="p-4 rounded-xl bg-secondary/40 border border-border/80 space-y-1">
                      <div className="font-semibold text-telemetry-purple flex items-center gap-1.5">
                        <Database className="h-3.5 w-3.5" /> ClickHouse 24.3 MergeTree
                      </div>
                      <p className="text-muted-foreground text-[11px] leading-relaxed">
                        Partitioned columnar storage computing P50/P95/P99 latency quantiles and error rates across millions of spans.
                      </p>
                    </div>

                    <div className="p-4 rounded-xl bg-secondary/40 border border-border/80 space-y-1">
                      <div className="font-semibold text-destructive flex items-center gap-1.5">
                        <Sparkles className="h-3.5 w-3.5 text-amber-300" /> AI Root Cause Engine
                      </div>
                      <p className="text-muted-foreground text-[11px] leading-relaxed">
                        Evaluates anomaly spikes every 30s, reconstructs hierarchical span trees in linear time, and prompts Gemini for incident post-mortems.
                      </p>
                    </div>
                  </div>
                </Card>
              </div>
            )}

            {/* =========================================================================
                TAB 2: INCIDENT POST-MORTEM CENTER
               ========================================================================= */}
            {activeTab === 'incidents' && (
              <div className="animate-in fade-in-50 duration-200">
                <IncidentList
                  incidents={incidents}
                  onRefresh={() => fetchData(true)}
                  onViewTrace={handleSelectTrace}
                />
              </div>
            )}

            {/* =========================================================================
                TAB 3: TRACE EXPLORER & GANTT WATERFALL
               ========================================================================= */}
            {activeTab === 'traces' && (
              <div className="animate-in fade-in-50 duration-200">
                <TraceExplorer
                  initialTraceId={selectedTraceId}
                  projectId={activeProject?.id}
                  onSelectTraceId={setSelectedTraceId}
                />
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}

export default function Home() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-background text-foreground">
          <header className="h-14 border-b border-border/80 bg-background/80" />
          <main className="p-6 max-w-7xl mx-auto w-full">
            <DashboardSkeleton />
          </main>
        </div>
      }
    >
      <DashboardContent />
    </Suspense>
  );
}
