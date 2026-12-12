'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  ExternalLink,
  Layers,
  ShieldAlert,
  X,
} from 'lucide-react';
import { api } from '@/lib/api';
import type {
  Incident,
  ServiceMapEdge,
  ServiceMapNode,
} from '@/lib/types';
import { cn, formatMs, formatPercent, timeAgo } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { Badge, SeverityBadge } from '@/components/ui/Badge';

export interface TopologyInspectorProps {
  selectedNode: ServiceMapNode | null;
  selectedEdge: ServiceMapEdge | null;
  allNodes: ServiceMapNode[];
  allEdges: ServiceMapEdge[];
  projectId?: string;
  onSelectNode: (nodeId: string) => void;
  onClose: () => void;
}

export function TopologyInspector({
  selectedNode,
  selectedEdge,
  allNodes,
  allEdges,
  projectId,
  onSelectNode,
  onClose,
}: TopologyInspectorProps) {
  const [serviceIncidents, setServiceIncidents] = useState<Incident[]>([]);
  const [loadingIncidents, setLoadingIncidents] = useState(false);

  useEffect(() => {
    if (!selectedNode || selectedNode.isVirtual) {
      setServiceIncidents([]);
      return;
    }

    let cancelled = false;
    setLoadingIncidents(true);
    api
      .getIncidents({
        projectId,
        serviceName: selectedNode.label,
        limit: 5,
      })
      .then((res) => {
        if (!cancelled) setServiceIncidents(res);
      })
      .catch(() => {
        if (!cancelled) setServiceIncidents([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingIncidents(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedNode?.id, projectId]);

  if (!selectedNode && !selectedEdge) {
    return null;
  }

  const nodeMap = new Map(allNodes.map((n) => [n.id, n]));

  if (selectedEdge) {
    const sourceNode = nodeMap.get(selectedEdge.source);
    const targetNode = nodeMap.get(selectedEdge.target);

    return (
      <aside className="w-full lg:w-[360px] shrink-0 border-t lg:border-t-0 lg:border-l border-border bg-card/95 backdrop-blur-md flex flex-col h-full overflow-y-auto z-20">
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-border/80">
          <div className="min-w-0">
            <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
              Dependency Edge
            </div>
            <h3 className="text-sm font-bold text-foreground flex items-center gap-1.5 mt-0.5 font-mono">
              <span className="truncate max-w-[120px]">
                {sourceNode?.label || selectedEdge.source}
              </span>
              <ArrowRight className="h-3.5 w-3.5 text-primary shrink-0" />
              <span className="truncate max-w-[120px]">
                {targetNode?.label || selectedEdge.target}
              </span>
            </h3>
          </div>
          <button
            onClick={onClose}
            className="h-7 w-7 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent"
            aria-label="Close inspector"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4 space-y-5 text-xs">
          <div className="grid grid-cols-2 gap-2.5 tabular-nums">
            <div className="rounded-xl border border-border bg-secondary/40 p-3">
              <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                Call Volume
              </div>
              <div className="text-base font-bold font-mono mt-0.5">
                {selectedEdge.rpm.toFixed(1)}{' '}
                <span className="text-[11px] font-normal text-muted-foreground">
                  rpm
                </span>
              </div>
              <div className="text-[10px] text-muted-foreground font-mono">
                {selectedEdge.callCount} calls
              </div>
            </div>

            <div className="rounded-xl border border-border bg-secondary/40 p-3">
              <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                Edge Error Rate
              </div>
              <div
                className={cn(
                  'text-base font-bold font-mono mt-0.5',
                  selectedEdge.errorRate >= 5
                    ? 'text-rose-600 dark:text-rose-400'
                    : selectedEdge.errorRate >= 1
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-600 dark:text-emerald-400',
                )}
              >
                {formatPercent(selectedEdge.errorRate)}
              </div>
              <div className="text-[10px] text-muted-foreground font-mono">
                {selectedEdge.errorCount} failed
              </div>
            </div>

            <div className="rounded-xl border border-border bg-secondary/40 p-3">
              <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                Avg Duration
              </div>
              <div className="text-base font-bold font-mono mt-0.5">
                {formatMs(selectedEdge.avgDurationMs)}
              </div>
            </div>

            <div className="rounded-xl border border-border bg-secondary/40 p-3">
              <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                P95 Latency
              </div>
              <div className="text-base font-bold font-mono mt-0.5">
                {formatMs(selectedEdge.p95DurationMs)}
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Connected Nodes
            </div>
            <div className="space-y-1.5">
              {sourceNode && (
                <button
                  onClick={() => onSelectNode(sourceNode.id)}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-lg border border-border bg-secondary/30 hover:bg-accent text-left transition-colors"
                >
                  <div>
                    <div className="text-[10px] text-muted-foreground">
                      Caller (Source)
                    </div>
                    <div className="font-mono font-semibold text-foreground">
                      {sourceNode.label}
                    </div>
                  </div>
                  <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground" />
                </button>
              )}
              {targetNode && (
                <button
                  onClick={() => onSelectNode(targetNode.id)}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-lg border border-border bg-secondary/30 hover:bg-accent text-left transition-colors"
                >
                  <div>
                    <div className="text-[10px] text-muted-foreground">
                      Callee (Target)
                    </div>
                    <div className="font-mono font-semibold text-foreground">
                      {targetNode.label}
                    </div>
                  </div>
                  <ArrowDownRight className="h-3.5 w-3.5 text-muted-foreground" />
                </button>
              )}
            </div>
          </div>

          <div className="pt-2 border-t border-border/60 flex flex-col gap-2">
            <Button asChild variant="primary" size="sm" className="w-full">
              <Link
                href={
                  targetNode?.sampleTraceId
                    ? `/traces?id=${encodeURIComponent(targetNode.sampleTraceId)}`
                    : '/traces'
                }
              >
                <Layers className="h-3.5 w-3.5" />
                Explore Distributed Traces
              </Link>
            </Button>
          </div>
        </div>
      </aside>
    );
  }

  if (!selectedNode) return null;

  const inboundEdges = allEdges.filter((e) => e.target === selectedNode.id);
  const outboundEdges = allEdges.filter((e) => e.source === selectedNode.id);
  const isBreach = selectedNode.healthStatus === 'BREACH';
  const isDegraded = selectedNode.healthStatus === 'DEGRADED';

  const maxLat = Math.max(selectedNode.p99LatencyMs, 1);

  return (
    <aside className="w-full lg:w-[360px] shrink-0 border-t lg:border-t-0 lg:border-l border-border bg-card/95 backdrop-blur-md flex flex-col h-full overflow-y-auto z-20">
      {/* Header */}
      <div className="flex items-start justify-between gap-2 px-4 py-3.5 border-b border-border/80">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
              {selectedNode.type}
            </span>
            <Badge
              variant={isBreach ? 'danger' : isDegraded ? 'warning' : 'success'}
              size="xs"
              pulse={isBreach}
            >
              {selectedNode.healthStatus}
            </Badge>
          </div>
          <h3 className="text-sm font-bold text-foreground font-mono truncate mt-1">
            {selectedNode.label}
          </h3>
        </div>
        <button
          onClick={onClose}
          className="h-7 w-7 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent shrink-0"
          aria-label="Close inspector"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="p-4 space-y-5 text-xs">
        {/* Breach / Warning Reasons */}
        {selectedNode.breachReasons.length > 0 && (
          <div
            className={cn(
              'rounded-xl border p-3 space-y-1.5',
              isBreach
                ? 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                : 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
            )}
          >
            <div className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>Health Diagnostics</span>
            </div>
            <ul className="space-y-1 text-[11px] leading-relaxed">
              {selectedNode.breachReasons.map((reason, idx) => (
                <li key={idx}>• {reason}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Throughput & Error KPIs */}
        <div className="grid grid-cols-2 gap-2.5 tabular-nums">
          <div className="rounded-xl border border-border bg-secondary/40 p-3">
            <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
              Throughput
            </div>
            <div className="text-base font-bold font-mono mt-0.5">
              {selectedNode.rpm.toFixed(1)}{' '}
              <span className="text-[11px] font-normal text-muted-foreground">
                rpm
              </span>
            </div>
            <div className="text-[10px] text-muted-foreground font-mono">
              {selectedNode.totalSpans.toLocaleString()} spans
            </div>
          </div>

          <div className="rounded-xl border border-border bg-secondary/40 p-3">
            <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
              Error Rate
            </div>
            <div
              className={cn(
                'text-base font-bold font-mono mt-0.5',
                selectedNode.errorRate >= 5
                  ? 'text-rose-600 dark:text-rose-400'
                  : selectedNode.errorRate >= 1
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-emerald-600 dark:text-emerald-400',
              )}
            >
              {formatPercent(selectedNode.errorRate)}
            </div>
            <div className="text-[10px] text-muted-foreground font-mono">
              {selectedNode.errorSpans.toLocaleString()} errors
            </div>
          </div>
        </div>

        {/* Latency Percentiles Bar Breakdown */}
        <div className="rounded-xl border border-border bg-secondary/35 p-3 space-y-2 tabular-nums">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            Latency Percentiles
          </div>
          {[
            { label: 'P50', value: selectedNode.p50LatencyMs, bar: 'bg-emerald-500' },
            { label: 'P95', value: selectedNode.p95LatencyMs, bar: 'bg-blue-500' },
            {
              label: 'P99',
              value: selectedNode.p99LatencyMs,
              bar:
                selectedNode.p99LatencyMs >= 2000
                  ? 'bg-rose-500'
                  : selectedNode.p99LatencyMs >= 1000
                    ? 'bg-amber-500'
                    : 'bg-indigo-500',
            },
          ].map((item) => (
            <div key={item.label} className="space-y-1">
              <div className="flex items-center justify-between text-[11px] font-mono">
                <span className="text-muted-foreground">{item.label}</span>
                <span className="font-semibold text-foreground">
                  {formatMs(item.value)}
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-secondary overflow-hidden">
                <div
                  className={cn('h-full rounded-full', item.bar)}
                  style={{
                    width: `${Math.max(4, Math.min(100, (item.value / maxLat) * 100))}%`,
                  }}
                />
              </div>
            </div>
          ))}
        </div>

        {/* Inbound Callers */}
        <div className="space-y-2">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            Inbound Callers ({inboundEdges.length})
          </div>
          {inboundEdges.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border p-2.5 text-[11px] text-muted-foreground">
              Entrypoint / root service (no upstream callers in window).
            </div>
          ) : (
            <div className="space-y-1.5">
              {inboundEdges.map((edge) => {
                const caller = nodeMap.get(edge.source);
                return (
                  <button
                    key={edge.id}
                    onClick={() => onSelectNode(edge.source)}
                    className="w-full flex items-center justify-between px-3 py-2 rounded-lg border border-border bg-secondary/30 hover:bg-accent text-left transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="font-mono font-semibold text-foreground truncate">
                        {caller?.label || edge.source}
                      </div>
                      <div className="text-[10px] text-muted-foreground font-mono tabular-nums">
                        {edge.rpm.toFixed(1)} rpm · {formatMs(edge.p95DurationMs)} P95
                      </div>
                    </div>
                    {edge.errorRate > 0 && (
                      <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-mono text-rose-600 dark:text-rose-400">
                        {edge.errorRate.toFixed(1)}%
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Outbound Dependencies */}
        <div className="space-y-2">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            Downstream Dependencies ({outboundEdges.length})
          </div>
          {outboundEdges.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border p-2.5 text-[11px] text-muted-foreground">
              Leaf node (no outbound dependencies recorded).
            </div>
          ) : (
            <div className="space-y-1.5">
              {outboundEdges.map((edge) => {
                const callee = nodeMap.get(edge.target);
                return (
                  <button
                    key={edge.id}
                    onClick={() => onSelectNode(edge.target)}
                    className="w-full flex items-center justify-between px-3 py-2 rounded-lg border border-border bg-secondary/30 hover:bg-accent text-left transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="font-mono font-semibold text-foreground truncate">
                        {callee?.label || edge.target}
                      </div>
                      <div className="text-[10px] text-muted-foreground font-mono tabular-nums">
                        {edge.rpm.toFixed(1)} rpm · {formatMs(edge.p95DurationMs)} P95
                      </div>
                    </div>
                    {edge.errorRate > 0 && (
                      <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-mono text-rose-600 dark:text-rose-400">
                        {edge.errorRate.toFixed(1)}%
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Recent / Active Incidents */}
        {!selectedNode.isVirtual && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              <span>Service Incidents</span>
              {loadingIncidents && (
                <span className="text-[10px] font-normal">Loading...</span>
              )}
            </div>
            {serviceIncidents.length === 0 && !loadingIncidents ? (
              <div className="rounded-lg border border-dashed border-border p-2.5 text-[11px] text-muted-foreground">
                No recorded incidents for this service.
              </div>
            ) : (
              <div className="space-y-1.5">
                {serviceIncidents.map((inc) => (
                  <Link
                    key={inc.id}
                    href={`/incidents?id=${encodeURIComponent(inc.id)}`}
                    className="block rounded-lg border border-border bg-secondary/30 hover:bg-accent p-2.5 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <SeverityBadge severity={inc.severity || 'P2'} />
                        <span className="font-mono text-[10px] font-semibold text-foreground">
                          {inc.status}
                        </span>
                      </div>
                      <span className="text-[10px] text-muted-foreground">
                        {timeAgo(inc.createdAt)}
                      </span>
                    </div>
                    <div className="text-[11px] text-muted-foreground line-clamp-2 mt-1">
                      {inc.summary}
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 1-Click Navigation Actions */}
        <div className="pt-3 border-t border-border/60 flex flex-col gap-2">
          <Button asChild variant="primary" size="sm" className="w-full">
            <Link
              href={
                selectedNode.sampleTraceId
                  ? `/traces?id=${encodeURIComponent(selectedNode.sampleTraceId)}`
                  : '/traces'
              }
            >
              <Layers className="h-3.5 w-3.5" />
              {selectedNode.sampleTraceId
                ? 'Inspect Sample Trace Waterfall'
                : 'Open Trace Explorer'}
              <ExternalLink className="h-3 w-3 ml-auto opacity-80" />
            </Link>
          </Button>

          {!selectedNode.isVirtual && (
            <Button asChild variant="outline" size="sm" className="w-full">
              <Link
                href={`/incidents?serviceName=${encodeURIComponent(selectedNode.label)}`}
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                View Service Incidents
                <ExternalLink className="h-3 w-3 ml-auto opacity-70" />
              </Link>
            </Button>
          )}
        </div>
      </div>
    </aside>
  );
}
