'use client';

import React from 'react';
import type { ServiceMetrics } from '@/lib/types';
import { formatMs, formatPercent, cn } from '@/lib/utils';
import { BarChart3, TrendingUp } from 'lucide-react';
import { Card } from '@/components/ui/card';

export interface LatencyChartsProps {
  services: ServiceMetrics[];
}

export function LatencyCharts({ services }: LatencyChartsProps) {
  if (!services || services.length === 0) return null;

  // Find max latency for relative scaling
  const maxLatency = Math.max(
    ...services.map((s) => Math.max(s.p99_latency_ms ?? s.p99LatencyMs ?? 0, 100)),
    500,
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* Latency Percentiles Distribution Chart */}
      <Card className="p-6 specular-card">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-telemetry-purple" />
              Latency Percentiles Comparison (P50 vs P95 vs P99)
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Microservice latency distribution across moving window
            </p>
          </div>
          <div className="flex items-center gap-3 text-[11px] font-mono">
            <span className="flex items-center gap-1.5 text-primary font-medium">
              <span className="h-2 w-2 rounded-sm bg-primary" /> P50
            </span>
            <span className="flex items-center gap-1.5 text-amber-700 dark:text-amber-400 font-medium">
              <span className="h-2 w-2 rounded-sm bg-amber-500" /> P95
            </span>
            <span className="flex items-center gap-1.5 text-destructive font-medium">
              <span className="h-2 w-2 rounded-sm bg-destructive" /> P99
            </span>
          </div>
        </div>

        <div className="space-y-4 mt-6">
          {services.map((s) => {
            const name = s.service_name || s.serviceName;
            const p50 = s.p50_latency_ms ?? s.p50LatencyMs ?? 0;
            const p95 = s.p95_latency_ms ?? s.p95LatencyMs ?? 0;
            const p99 = s.p99_latency_ms ?? s.p99LatencyMs ?? 0;

            const p50Pct = Math.min((p50 / maxLatency) * 100, 100);
            const p95Pct = Math.min((p95 / maxLatency) * 100, 100);
            const p99Pct = Math.min((p99 / maxLatency) * 100, 100);

            return (
              <div key={name} className="space-y-1.5">
                <div className="flex justify-between items-baseline text-xs">
                  <span className="font-semibold text-foreground/90">{name}</span>
                  <div className="flex items-center gap-2 font-mono text-[11px] text-muted-foreground tabular-nums">
                    <span className="text-primary font-medium">{formatMs(p50)}</span>
                    <span className="text-border">/</span>
                    <span className="text-amber-700 dark:text-amber-400 font-medium">{formatMs(p95)}</span>
                    <span className="text-border">/</span>
                    <span className="text-destructive font-bold">
                      {formatMs(p99)}
                    </span>
                  </div>
                </div>

                <div className="relative h-3.5 w-full bg-secondary/80 rounded-md overflow-hidden border border-border/80 flex items-center">
                  {/* P99 bar (underneath, widest) */}
                  <div
                    className="absolute left-0 top-0 bottom-0 bg-destructive/60 rounded-r-md transition-all duration-500"
                    style={{ width: `${Math.max(p99Pct, 1)}%` }}
                  />
                  {/* P95 bar */}
                  <div
                    className="absolute left-0 top-0 bottom-0 bg-amber-500/75 rounded-r-md transition-all duration-500"
                    style={{ width: `${Math.max(p95Pct, 1)}%` }}
                  />
                  {/* P50 bar (front, shortest) */}
                  <div
                    className="absolute left-0 top-0 bottom-0 bg-primary rounded-r-md transition-all duration-500"
                    style={{ width: `${Math.max(p50Pct, 1)}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      {/* Throughput & Error Rate Matrix */}
      <Card className="p-6 specular-card">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              Throughput &amp; Error Intensity
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Service span volume correlated with error rate spikes
            </p>
          </div>
        </div>

        <div className="space-y-4 mt-6">
          {services.map((s) => {
            const name = s.service_name || s.serviceName;
            const total = s.total_spans ?? s.totalSpans ?? 0;
            const errorRate = s.error_rate ?? s.errorRate ?? 0;
            const errors = s.error_spans ?? s.errorSpans ?? 0;
            const maxSpans = Math.max(
              ...services.map((svc) => svc.total_spans ?? svc.totalSpans ?? 0),
              10,
            );
            const spanPct = Math.min((total / maxSpans) * 100, 100);

            return (
              <div key={name} className="space-y-1.5">
                <div className="flex justify-between items-baseline text-xs">
                  <span className="font-semibold text-foreground/90">{name}</span>
                  <div className="flex items-center gap-2.5 font-mono text-[11px] tabular-nums">
                    <span className="text-muted-foreground">{total} spans</span>
                    <span
                      className={cn(
                        'px-1.5 py-0.5 rounded font-semibold border',
                        errorRate >= 5.0
                          ? 'bg-destructive/15 text-destructive border-destructive/30'
                          : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25',
                      )}
                    >
                      {formatPercent(errorRate)} err
                    </span>
                  </div>
                </div>

                <div className="relative h-3.5 w-full bg-secondary/80 rounded-md overflow-hidden border border-border/80 flex items-center">
                  <div
                    className={cn(
                      'h-full rounded-r-md transition-all duration-500',
                      errorRate >= 5.0
                        ? 'bg-gradient-to-r from-primary to-destructive'
                        : 'bg-gradient-to-r from-primary to-cyan-500',
                    )}
                    style={{ width: `${Math.max(spanPct, 2)}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
