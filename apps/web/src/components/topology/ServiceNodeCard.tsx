'use client';

import React, { memo } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Database,
  Globe,
  Layers,
  Server,
  ShieldAlert,
  Zap,
} from 'lucide-react';
import { cn, formatMs, formatPercent } from '@/lib/utils';
import { Badge } from '@/components/ui/Badge';
import type { ServiceNodeType } from '@/lib/types';
import type { ServiceFlowNode } from './topology-layout';

function getNodeTypeMeta(type: ServiceNodeType, isVirtual?: boolean) {
  switch (type) {
    case 'DATABASE':
      return {
        icon: Database,
        tag: isVirtual ? 'Virtual Database' : 'Database',
        iconClass:
          'bg-purple-500/12 text-purple-600 dark:text-purple-400 border-purple-500/25',
      };
    case 'CACHE':
      return {
        icon: Zap,
        tag: isVirtual ? 'Virtual Cache' : 'Cache',
        iconClass:
          'bg-amber-500/12 text-amber-600 dark:text-amber-400 border-amber-500/25',
      };
    case 'QUEUE':
      return {
        icon: Layers,
        tag: isVirtual ? 'Virtual Queue' : 'Message Queue',
        iconClass:
          'bg-cyan-500/12 text-cyan-600 dark:text-cyan-400 border-cyan-500/25',
      };
    case 'EXTERNAL':
      return {
        icon: Globe,
        tag: 'External API',
        iconClass:
          'bg-slate-500/12 text-slate-600 dark:text-slate-300 border-slate-500/25',
      };
    default:
      return {
        icon: Server,
        tag: 'OTel Service',
        iconClass:
          'bg-blue-500/12 text-blue-600 dark:text-blue-400 border-blue-500/25',
      };
  }
}

export const ServiceNodeCard = memo(function ServiceNodeCard({
  data,
}: NodeProps<ServiceFlowNode>) {
  const { node, direction, isFocusMode, isSelected, isSearchDimmed, blastRole } = data;
  const meta = getNodeTypeMeta(node.type, node.isVirtual);
  const Icon = meta.icon;

  const isBreach = node.healthStatus === 'BREACH';
  const isDegraded = node.healthStatus === 'DEGRADED';
  const isDimmed = (isFocusMode && blastRole === 'unrelated') || isSearchDimmed;
  const isHorizontal = direction === 'LR';

  const errorBarPct = Math.min(Math.max(node.errorRate, 0), 100);

  return (
    <div
      className={cn(
        'group relative w-[264px] rounded-xl border specular-card overflow-hidden transition-all duration-200 select-none cursor-pointer',
        node.isVirtual && 'border-dashed',
        isBreach
          ? 'border-rose-500/60 shadow-[0_0_26px_-6px_rgba(244,63,94,0.45)]'
          : isDegraded
            ? 'border-amber-500/55 shadow-[0_0_20px_-8px_rgba(245,158,11,0.35)]'
            : 'border-border/90 hover:border-primary/50',
        isSelected && 'ring-2 ring-primary ring-offset-2 ring-offset-background',
        isDimmed && 'opacity-20 saturate-50',
      )}
    >
      {/* Top 3px Health Accent Stripe */}
      <div
        className={cn(
          'h-[3px] w-full',
          isBreach
            ? 'bg-gradient-to-r from-rose-500 via-red-500 to-rose-400'
            : isDegraded
              ? 'bg-gradient-to-r from-amber-500 via-orange-400 to-amber-400'
              : 'bg-gradient-to-r from-emerald-500 via-teal-400 to-emerald-400',
        )}
      />

      {/* Recessed Connection Handles (edges attach cleanly flush with card border) */}
      <Handle
        type="target"
        position={isHorizontal ? Position.Left : Position.Top}
        className="!opacity-0 !w-2 !h-2 !border-0"
      />
      <Handle
        type="source"
        position={isHorizontal ? Position.Right : Position.Bottom}
        className="!opacity-0 !w-2 !h-2 !border-0"
      />

      <div className="p-3.5 space-y-3">
        {/* Header: Icon + Name + Health Pill */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={cn(
                'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border',
                meta.iconClass,
              )}
            >
              <Icon className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div
                className="text-[13px] font-bold text-foreground truncate tracking-tight leading-snug"
                title={node.label}
              >
                {node.label}
              </div>
              <div className="text-[10px] text-muted-foreground truncate">
                {meta.tag}
              </div>
            </div>
          </div>

          <Badge
            variant={isBreach ? 'danger' : isDegraded ? 'warning' : 'success'}
            size="xs"
            pulse={isBreach}
            className="shrink-0"
          >
            {node.healthStatus}
          </Badge>
        </div>

        {/* Clean 3-Column Metrics Strip */}
        <div className="grid grid-cols-3 divide-x divide-border/70 rounded-lg border border-border/70 bg-secondary/45 py-1.5 text-center tabular-nums">
          <div className="px-1.5">
            <div className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">
              RPM
            </div>
            <div className="text-xs font-bold font-mono text-foreground mt-0.5">
              {node.rpm.toFixed(1)}
            </div>
          </div>

          <div className="px-1.5">
            <div className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">
              Errors
            </div>
            <div
              className={cn(
                'text-xs font-bold font-mono mt-0.5',
                node.errorRate >= 5
                  ? 'text-rose-600 dark:text-rose-400'
                  : node.errorRate >= 1
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-emerald-600 dark:text-emerald-400',
              )}
            >
              {formatPercent(node.errorRate)}
            </div>
          </div>

          <div className="px-1.5">
            <div className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">
              P99
            </div>
            <div
              className={cn(
                'text-xs font-bold font-mono mt-0.5',
                node.p99LatencyMs >= 2000
                  ? 'text-rose-600 dark:text-rose-400'
                  : node.p99LatencyMs >= 1000
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-foreground',
              )}
            >
              {formatMs(node.p99LatencyMs)}
            </div>
          </div>
        </div>

        {/* Footer: Incident Count / Blast Radius Tag / Error Progress Bar */}
        <div className="space-y-1.5">
          {(node.activeIncidentCount > 0 ||
            (isFocusMode && (blastRole === 'upstream' || blastRole === 'downstream'))) && (
            <div className="flex items-center justify-between gap-1.5 text-[10px]">
              {node.activeIncidentCount > 0 ? (
                <span className="inline-flex items-center gap-1 rounded-md bg-rose-500/12 px-1.5 py-0.5 font-mono font-semibold text-rose-600 dark:text-rose-400 border border-rose-500/25">
                  <ShieldAlert className="h-3 w-3" />
                  {node.activeIncidentCount} open
                </span>
              ) : (
                <span />
              )}

              {isFocusMode && blastRole === 'upstream' && (
                <span className="inline-flex items-center gap-0.5 rounded-md bg-blue-500/12 px-1.5 py-0.5 font-mono font-medium text-blue-600 dark:text-blue-400 border border-blue-500/25">
                  <ArrowUpRight className="h-3 w-3" />
                  Caller
                </span>
              )}
              {isFocusMode && blastRole === 'downstream' && (
                <span className="inline-flex items-center gap-0.5 rounded-md bg-amber-500/12 px-1.5 py-0.5 font-mono font-medium text-amber-600 dark:text-amber-400 border border-amber-500/25">
                  <ArrowDownRight className="h-3 w-3" />
                  Downstream
                </span>
              )}
            </div>
          )}

          {/* Subtle Error Health Bar */}
          <div className="h-1 w-full rounded-full bg-secondary overflow-hidden">
            <div
              className={cn(
                'h-full rounded-full transition-all duration-500',
                isBreach
                  ? 'bg-rose-500'
                  : isDegraded
                    ? 'bg-amber-500'
                    : 'bg-emerald-500',
              )}
              style={{
                width: `${errorBarPct > 0 ? Math.max(errorBarPct, 6) : 100}%`,
                opacity: errorBarPct > 0 ? 1 : 0.35,
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
});
