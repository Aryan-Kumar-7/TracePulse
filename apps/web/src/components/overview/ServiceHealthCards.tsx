'use client';

import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  Code,
  Copy,
  Flame,
  Gauge,
  Layers,
  Radio,
  Server,
  Terminal,
  Zap,
} from 'lucide-react';
import type { ServiceMetrics } from '@/lib/types';
import { formatMs, formatPercent, cn } from '@/lib/utils';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/card';

export interface ServiceHealthCardsProps {
  services: ServiceMetrics[];
  onSelectTrace?: (traceId: string) => void;
}

export function ServiceHealthCards({
  services,
  onSelectTrace,
}: ServiceHealthCardsProps) {
  const [activeTab, setActiveTab] = useState<'chaos' | 'normal' | 'curl'>('chaos');
  const [copied, setCopied] = useState(false);

  const snippets = {
    chaos: 'pnpm simulate:chaos --duration 15 --rps 8',
    normal: 'pnpm simulate --duration 15 --rps 8',
    curl: 'curl -s -X POST http://localhost:4000/v1/traces -H "Content-Type: application/json"',
  };

  const copyCommand = (cmd: string) => {
    navigator.clipboard.writeText(cmd);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (!services || services.length === 0) {
    return (
      <Card className="p-6 sm:p-8 specular-card">
        <div className="max-w-2xl mx-auto text-center space-y-4">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 border border-primary/20 text-primary">
            <Radio className="h-5 w-5 animate-pulse" />
          </div>

          <div>
            <h4 className="text-base font-bold text-foreground tracking-tight">
              Awaiting Telemetry Ingestion
            </h4>
            <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
              TracePulse Fastify receiver is listening for OpenTelemetry spans on port 4000. Send spans from your services or trigger mock traffic below.
            </p>
          </div>

          {/* Quickstart Command Tabs */}
          <div className="rounded-xl border border-border bg-secondary/50 p-3 text-left space-y-2.5">
            <div className="flex items-center justify-between border-b border-border/80 pb-2">
              <div className="flex items-center gap-1.5 text-xs">
                <button
                  onClick={() => setActiveTab('chaos')}
                  className={cn(
                    'px-2.5 py-1 rounded-md font-medium text-xs transition-colors',
                    activeTab === 'chaos'
                      ? 'bg-card text-foreground shadow-sm border border-border'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  Chaos Simulation
                </button>
                <button
                  onClick={() => setActiveTab('normal')}
                  className={cn(
                    'px-2.5 py-1 rounded-md font-medium text-xs transition-colors',
                    activeTab === 'normal'
                      ? 'bg-card text-foreground shadow-sm border border-border'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  Normal Traffic
                </button>
                <button
                  onClick={() => setActiveTab('curl')}
                  className={cn(
                    'px-2.5 py-1 rounded-md font-medium text-xs transition-colors',
                    activeTab === 'curl'
                      ? 'bg-card text-foreground shadow-sm border border-border'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  OTLP Endpoint
                </button>
              </div>

              <span className="text-[10px] font-mono text-muted-foreground hidden sm:inline">
                Terminal
              </span>
            </div>

            <div className="flex items-center justify-between gap-3 p-2.5 rounded-lg bg-card border border-border/80 font-mono text-xs min-w-0">
              <div className="min-w-0 flex-1 overflow-x-auto">
                <code className="text-primary whitespace-nowrap select-all">
                  {snippets[activeTab]}
                </code>
              </div>
              <Button
                variant="outline"
                size="xs"
                onClick={() => copyCommand(snippets[activeTab])}
                className="shrink-0 h-6 px-2 text-[11px]"
                leftIcon={
                  copied ? (
                    <Check className="h-3 w-3 text-emerald-500" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )
                }
              >
                {copied ? 'Copied' : 'Copy'}
              </Button>
            </div>

            <p className="text-[11px] text-muted-foreground leading-relaxed">
              {activeTab === 'chaos' &&
                'Generates high-concurrency requests with cascading DB connection pool timeouts and 5xx errors to evaluate real-time incident diagnosis.'}
              {activeTab === 'normal' &&
                'Generates healthy multi-service distributed traces across Gateway, Auth, Order, Payment, and Database spans.'}
              {activeTab === 'curl' &&
                'TracePulse ingests standard W3C TraceContext and OpenTelemetry HTTP/JSON on port 4000.'}
            </p>
          </div>
        </div>
      </Card>
    );
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-4">
      {services.map((svc) => {
        const name = svc.service_name || svc.serviceName;
        const total = svc.total_spans ?? svc.totalSpans ?? 0;
        const errors = svc.error_spans ?? svc.errorSpans ?? 0;
        const errorRate = svc.error_rate ?? svc.errorRate ?? 0;
        const p50 = svc.p50_latency_ms ?? svc.p50LatencyMs ?? 0;
        const p95 = svc.p95_latency_ms ?? svc.p95LatencyMs ?? 0;
        const p99 = svc.p99_latency_ms ?? svc.p99LatencyMs ?? 0;
        const throughput =
          svc.throughput ?? svc.throughputRpm ?? Math.round(total / 5);
        const sampleTrace = svc.sample_trace_id || svc.sampleTraceId;

        const isErrorBreached = errorRate >= 5.0;
        const isLatencyBreached = p99 >= 2000;
        const hasAnomaly = isErrorBreached || isLatencyBreached;

        return (
          <Card
            key={name}
            className={cn(
              'group relative p-5 transition-all duration-150 hover:shadow-md specular-card flex flex-col justify-between',
              hasAnomaly
                ? 'border-destructive/40 bg-destructive/[0.02]'
                : 'border-border hover:border-foreground/20',
            )}
          >
            <div>
              {/* Header: Service Name & Status Badge */}
              <div className="flex items-start justify-between gap-2 mb-3">
                <div className="min-w-0">
                  <h4 className="text-sm sm:text-base font-bold text-foreground tracking-tight flex items-center gap-1.5 truncate">
                    <Server className="h-3.5 w-3.5 text-primary shrink-0" />
                    <span className="truncate">{name}</span>
                  </h4>
                  <div className="text-[11px] text-muted-foreground mt-0.5 flex items-center gap-1.5 font-sans">
                    <span className="tabular-nums font-medium text-foreground/80">{throughput} RPM</span>
                    <span className="text-border">•</span>
                    <span className="tabular-nums">{total.toLocaleString()} spans</span>
                  </div>
                </div>

                {hasAnomaly ? (
                  <Badge variant="danger" size="xs" pulse className="shrink-0">
                    BREACH
                  </Badge>
                ) : (
                  <Badge variant="success" size="xs" className="shrink-0">
                    HEALTHY
                  </Badge>
                )}
              </div>

              {/* Error Rate Bar */}
              <div className="mt-3 space-y-1">
                <div className="flex justify-between text-xs font-sans">
                  <span className="text-muted-foreground text-[11px]">Error Rate</span>
                  <span
                    className={cn(
                      'font-semibold text-xs tabular-nums',
                      isErrorBreached ? 'text-destructive font-bold' : 'text-emerald-600 dark:text-emerald-400',
                    )}
                  >
                    {formatPercent(errorRate)}
                    {errors > 0 && ` (${errors} err)`}
                  </span>
                </div>
                <div className="h-1.5 w-full bg-secondary rounded-full overflow-hidden border border-border/40">
                  <div
                    className={cn(
                      'h-full rounded-full transition-all duration-500',
                      isErrorBreached
                        ? 'bg-destructive'
                        : errorRate > 0
                          ? 'bg-amber-400'
                          : 'bg-emerald-500',
                    )}
                    style={{ width: `${Math.min(Math.max(errorRate, 0), 100)}%` }}
                  />
                </div>
              </div>

              {/* Latency Quantiles Grid */}
              <div className="mt-4 pt-3 border-t border-border/60 grid grid-cols-3 gap-2 text-center font-sans">
                <div className="rounded-lg bg-secondary/60 p-2 border border-border/60">
                  <div className="text-[10px] uppercase font-semibold text-muted-foreground">
                    P50
                  </div>
                  <div className="text-xs font-bold text-foreground mt-0.5 tabular-nums">
                    {formatMs(p50)}
                  </div>
                </div>

                <div className="rounded-lg bg-secondary/60 p-2 border border-border/60">
                  <div className="text-[10px] uppercase font-semibold text-muted-foreground">
                    P95
                  </div>
                  <div className="text-xs font-bold text-foreground mt-0.5 tabular-nums">
                    {formatMs(p95)}
                  </div>
                </div>

                <div
                  className={cn(
                    'rounded-lg p-2 border',
                    isLatencyBreached
                      ? 'bg-destructive/10 border-destructive/30'
                      : 'bg-secondary/60 border-border/60',
                  )}
                >
                  <div
                    className={cn(
                      'text-[10px] uppercase font-semibold',
                      isLatencyBreached ? 'text-destructive' : 'text-muted-foreground',
                    )}
                  >
                    P99
                  </div>
                  <div
                    className={cn(
                      'text-xs font-bold mt-0.5 tabular-nums',
                      isLatencyBreached ? 'text-destructive' : 'text-foreground',
                    )}
                  >
                    {formatMs(p99)}
                  </div>
                </div>
              </div>
            </div>

            {/* Sample Trace Explorer Action */}
            {sampleTrace && onSelectTrace && (
              <Button
                variant="outline"
                size="xs"
                onClick={() => onSelectTrace(sampleTrace)}
                className="mt-3.5 w-full h-7 text-xs font-mono"
                rightIcon={<ArrowUpRight className="h-3 w-3 text-muted-foreground" />}
              >
                Inspect Sample Trace
              </Button>
            )}
          </Card>
        );
      })}
    </div>
  );
}
