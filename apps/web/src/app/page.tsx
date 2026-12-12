'use client';

import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Clock,
  Database,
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
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import type { DeploymentItem, Incident, ServiceMetrics } from '@/lib/types';
import { cn, formatMs, formatNumber, formatPercent, timeAgo } from '@/lib/utils';
import { MetricStatCard } from '@/components/overview/MetricStatCard';
import { ServiceHealthCards } from '@/components/overview/ServiceHealthCards';
import { LatencyCharts } from '@/components/overview/LatencyCharts';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/card';
import { DashboardSkeleton } from '@/components/layout/Skeletons';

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

function DashboardContent() {
  const router = useRouter();
  const { activeProject, isLoading: authLoading } = useAuth();

  const [timeRange, setTimeRange] = useState<TimeRange>('5m');
  const [services, setServices] = useState<ServiceMetrics[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [deployments, setDeployments] = useState<DeploymentItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const requestSeqRef = useRef(0);
  const prevProjectIdRef = useRef<string | undefined>(activeProject?.id);

  const fetchData = useCallback(
    async (isManual = false) => {
      if (authLoading) return;
      const seq = ++requestSeqRef.current;

      if (!activeProject?.id) {
        setServices([]);
        setIncidents([]);
        setDeployments([]);
        setIsLoading(false);
        setIsRefreshing(false);
        return;
      }

      try {
        if (isManual) setIsRefreshing(true);
        setFetchError(null);

        const minutes = getMinutesForRange(timeRange);
        const [metricsRes, incidentsRes, deploymentsRes] = await Promise.allSettled([
          api.getServiceMetrics(minutes, activeProject.id),
          api.getIncidents({ projectId: activeProject.id, limit: 50 }),
          api.getDeployments({ projectId: activeProject.id, limit: 4 }),
        ]);

        if (requestSeqRef.current !== seq) return;

        const failedParts: string[] = [];

        if (metricsRes.status === 'fulfilled') {
          setServices(metricsRes.value);
        } else {
          failedParts.push('service metrics');
        }

        if (incidentsRes.status === 'fulfilled') {
          setIncidents(incidentsRes.value);
        } else {
          failedParts.push('incidents');
        }

        if (deploymentsRes.status === 'fulfilled') {
          setDeployments(deploymentsRes.value.deployments || []);
        } else {
          setDeployments([]);
        }

        if (failedParts.length > 0) {
          setFetchError(
            `Unable to load ${failedParts.join(' and ')} from the TracePulse API. Check backend connectivity and retry.`,
          );
        }
      } finally {
        if (requestSeqRef.current === seq) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [authLoading, activeProject?.id, timeRange],
  );

  // Clear stale project telemetry immediately on project switch
  useEffect(() => {
    if (
      prevProjectIdRef.current !== undefined &&
      prevProjectIdRef.current !== activeProject?.id
    ) {
      setServices([]);
      setIncidents([]);
      setDeployments([]);
      setFetchError(null);
      setIsLoading(true);
    }
    prevProjectIdRef.current = activeProject?.id;
  }, [activeProject?.id]);

  useEffect(() => {
    fetchData(false);
  }, [fetchData]);

  // 15s background polling
  useEffect(() => {
    if (authLoading || !activeProject?.id) return;
    const interval = setInterval(() => fetchData(false), 15000);
    return () => clearInterval(interval);
  }, [authLoading, activeProject?.id, fetchData]);

  // Global Aggregates
  const totalSpans = services.reduce(
    (sum, s) => sum + (s.total_spans ?? s.totalSpans ?? 0),
    0,
  );
  const totalErrorSpans = services.reduce(
    (sum, s) => sum + (s.error_spans ?? s.errorSpans ?? 0),
    0,
  );
  const globalErrorRate = totalSpans > 0 ? (totalErrorSpans / totalSpans) * 100 : 0;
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
      <div className="flex-1 p-5 sm:p-7 max-w-7xl mx-auto w-full space-y-6">
        {/* Unified Page Header */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 pb-5 border-b border-border/70">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-foreground font-sans">
                System Overview
              </h1>
              <span className="rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25 px-2 py-0.5 text-[10px] font-mono font-semibold">
                Live OTel
              </span>
              {openIncidentsCount > 0 && (
                <Link
                  href="/incidents"
                  className="rounded-full bg-destructive/15 px-2.5 py-0.5 text-[11px] font-semibold text-destructive border border-destructive/30 animate-pulse hover:bg-destructive/20 transition-colors"
                >
                  {openIncidentsCount} Active Incident{openIncidentsCount > 1 ? 's' : ''}
                </Link>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              OTLP span ingestion, ClickHouse columnar aggregates, and real-time anomaly detection.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Time-Range Selector */}
            <div className="flex items-center rounded-lg bg-secondary/80 p-0.5 border border-border/60 text-xs font-mono">
              {(['5m', '15m', '1h', '24h'] as const).map((tr) => (
                <button
                  type="button"
                  key={tr}
                  onClick={() => setTimeRange(tr)}
                  className={cn(
                    'px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors',
                    timeRange === tr
                      ? 'bg-card text-foreground border border-border shadow-sm'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                  title={`Filter telemetry for last ${tr}`}
                >
                  {tr}
                </button>
              ))}
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => fetchData(true)}
              disabled={isRefreshing}
              leftIcon={
                <RefreshCw
                  className={cn(
                    'h-3.5 w-3.5 text-muted-foreground',
                    isRefreshing && 'animate-spin text-primary',
                  )}
                />
              }
            >
              Refresh
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => router.push('/traces')}
              leftIcon={<Layers className="h-3.5 w-3.5 text-primary" />}
            >
              Traces
            </Button>

            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => router.push('/incidents')}
              leftIcon={<ShieldAlert className="h-3.5 w-3.5" />}
            >
              Incidents ({openIncidentsCount})
            </Button>
          </div>
        </div>

        {fetchError && (
          <div
            role="alert"
            className="rounded-xl border border-destructive/40 bg-destructive/10 p-3.5 text-xs text-destructive flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{fetchError}</span>
            </div>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => fetchData(true)}
              className="shrink-0 border-destructive/30 text-destructive hover:bg-destructive/15"
            >
              Retry
            </Button>
          </div>
        )}

        {isLoading ? (
          <DashboardSkeleton />
        ) : (
          <div className="space-y-7 animate-in fade-in-0 duration-200">
            {/* Top Summary Stat Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <MetricStatCard
                title="Global Throughput"
                value={`${formatNumber(globalRpm)} RPM`}
                subtitle={
                  totalSpans > 0
                    ? `${totalSpans.toLocaleString()} spans (${timeRange})`
                    : `0 spans (${timeRange})`
                }
                icon={Gauge}
                iconColor="text-primary"
                trend={{
                  label:
                    totalSpans > 0
                      ? `${services.length} Service${services.length === 1 ? '' : 's'}`
                      : 'Awaiting Traffic',
                  isNeutral: true,
                }}
              />

              <MetricStatCard
                title="Overall Error Rate"
                value={formatPercent(globalErrorRate)}
                subtitle={`${totalErrorSpans.toLocaleString()} failing spans`}
                icon={AlertTriangle}
                iconColor={
                  globalErrorRate >= 5.0
                    ? 'text-destructive'
                    : 'text-emerald-600 dark:text-emerald-400'
                }
                status={globalErrorRate >= 5.0 ? 'critical' : 'normal'}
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
                subtitle="Peak service latency"
                icon={Clock}
                iconColor={
                  maxP99 >= 2000
                    ? 'text-destructive'
                    : 'text-amber-600 dark:text-amber-400'
                }
                status={maxP99 >= 2000 ? 'critical' : 'normal'}
                trend={{
                  label:
                    totalSpans > 0 && maxP99 >= 2000 ? '> 2000ms SLA' : 'Within SLA',
                  isPositive: maxP99 < 2000,
                }}
              />

              <MetricStatCard
                title="Median Latency (P50)"
                value={formatMs(avgP50)}
                subtitle={`Peak P95: ${formatMs(maxP95)}`}
                icon={Activity}
                iconColor="text-telemetry-purple"
                trend={{
                  label: totalSpans > 0 ? `Window: ${timeRange}` : 'Idle',
                  isNeutral: totalSpans === 0,
                  isPositive: totalSpans > 0,
                }}
              />
            </div>

            {/* Recent Cloud Deployments Correlation Strip */}
            <Card className="p-4 sm:p-5 border-border bg-card/70">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                <div className="flex items-center gap-2">
                  <Rocket className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  <h2 className="text-sm font-bold text-foreground">
                    Recent Cloud Deployments
                  </h2>
                  <span className="text-[11px] text-muted-foreground hidden sm:inline">
                    Render &amp; Vercel releases correlated with incidents
                  </span>
                </div>
                <Link
                  href={deployments.length > 0 ? '/deployments' : '/settings/integrations'}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                >
                  <span>
                    {deployments.length > 0 ? 'View Full Timeline' : 'Connect Render / Vercel'}
                  </span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>

              {deployments.length === 0 ? (
                <div className="text-xs text-muted-foreground py-2">
                  No Render or Vercel deployments tracked for this project yet. Connect a provider
                  to correlate releases with incident spikes.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                  {deployments.map((dep) => (
                    <div
                      key={dep.id}
                      className="p-3 rounded-xl border border-border/80 bg-background/60 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[10px] font-bold text-indigo-700 dark:text-indigo-400">
                          {dep.provider} • {dep.environment}
                        </span>
                        <span
                          className={cn(
                            'rounded-full px-1.5 py-0.5 text-[10px] font-semibold border',
                            dep.status === 'READY'
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                              : dep.status === 'FAILED'
                                ? 'bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/30'
                                : 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30',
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
                          <span className="truncate">{dep.branch || 'main'}</span>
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
              <div>
                <h2 className="text-sm sm:text-base font-bold text-foreground tracking-tight flex items-center gap-2">
                  <Server className="h-4 w-4 text-primary" />
                  Microservice Health &amp; Anomaly Metrics
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Live throughput, error spikes, and P99 tail latency from ClickHouse MergeTree
                </p>
              </div>

              <ServiceHealthCards services={services} onSelectTrace={handleSelectTrace} />
            </div>

            {/* Latency Percentiles & Intensity Charts */}
            <LatencyCharts services={services} />

            {/* System Architecture Blueprint Card */}
            <Card className="p-6">
              <h2 className="text-sm font-bold text-foreground mb-3 flex items-center gap-2">
                <Terminal className="h-4 w-4 text-primary" />
                Pipeline Infrastructure Architecture
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <div className="p-4 rounded-xl bg-secondary/40 border border-border/80 space-y-1">
                  <div className="font-semibold text-primary flex items-center gap-1.5">
                    <Radio className="h-3.5 w-3.5" /> Fastify OTLP Gateway
                  </div>
                  <p className="text-muted-foreground text-[11px] leading-relaxed">
                    Sub-15ms roundtrip ingestion on port 4000 buffering spans into Redis Streams
                    with approximate trimming.
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-secondary/40 border border-border/80 space-y-1">
                  <div className="font-semibold text-telemetry-purple flex items-center gap-1.5">
                    <Database className="h-3.5 w-3.5" /> ClickHouse 24.3 MergeTree
                  </div>
                  <p className="text-muted-foreground text-[11px] leading-relaxed">
                    Partitioned columnar storage computing P50/P95/P99 latency quantiles and error
                    rates across millions of spans.
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-secondary/40 border border-border/80 space-y-1">
                  <div className="font-semibold text-destructive flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" /> AI Root
                    Cause Engine
                  </div>
                  <p className="text-muted-foreground text-[11px] leading-relaxed">
                    Evaluates anomaly spikes every 30s, reconstructs hierarchical span trees in
                    linear time, and prompts Gemini for incident post-mortems.
                  </p>
                </div>
              </div>
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}

export default function Home() {
  return (
    <Suspense
      fallback={
        <div className="p-6 max-w-7xl mx-auto w-full">
          <DashboardSkeleton />
        </div>
      }
    >
      <DashboardContent />
    </Suspense>
  );
}
