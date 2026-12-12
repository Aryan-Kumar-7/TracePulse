'use client';

import React, { memo } from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  type EdgeProps,
} from '@xyflow/react';
import { cn, formatMs } from '@/lib/utils';
import type { TrafficFlowEdge } from './topology-layout';

export const TrafficEdge = memo(function TrafficEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  data,
}: EdgeProps<TrafficFlowEdge>) {
  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  const edge = data?.edge;
  const isFocusMode = data?.isFocusMode ?? false;
  const isHighlighted = data?.isHighlighted ?? true;
  const isSelected = data?.isSelected ?? false;
  const isDimmed = isFocusMode && !isHighlighted;

  const status = edge?.status ?? 'HEALTHY';
  const strokeColor =
    status === 'BREACH'
      ? '#f43f5e'
      : status === 'DEGRADED'
        ? '#f59e0b'
        : '#3b82f6';

  const rpm = edge?.rpm ?? 0;
  const flowDuration = Math.max(0.6, Math.min(2.2, 2.0 - Math.log10(rpm + 1) * 0.55));
  const strokeWidth = isSelected ? 2.75 : rpm >= 30 ? 2.25 : 1.75;

  return (
    <>
      {/* Soft ambient aura track */}
      <BaseEdge
        id={`${id}-aura`}
        path={edgePath}
        style={{
          stroke: strokeColor,
          strokeWidth: strokeWidth + 4,
          opacity: isDimmed ? 0.04 : isSelected ? 0.22 : 0.1,
        }}
      />

      {/* Animated dashed traffic flow */}
      <path
        id={id}
        d={edgePath}
        fill="none"
        markerEnd={markerEnd}
        className="react-flow__edge-path tracepulse-edge-animated transition-opacity duration-200"
        style={
          {
            stroke: strokeColor,
            strokeWidth,
            strokeDasharray: '6 6',
            strokeDashoffset: 0,
            opacity: isDimmed ? 0.12 : isSelected ? 1 : 0.85,
            '--flow-duration': `${flowDuration.toFixed(2)}s`,
          } as React.CSSProperties
        }
      />

      {/* Compact centered pill in the open ranksep gap */}
      {edge && !isDimmed && (
        <EdgeLabelRenderer>
          <div
            style={{
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
            }}
            className="nodrag nopan pointer-events-auto absolute"
          >
            <div
              className={cn(
                'flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-mono shadow-sm backdrop-blur-md transition-all cursor-pointer tabular-nums whitespace-nowrap',
                status === 'BREACH'
                  ? 'bg-card/95 border-rose-500/45 text-rose-600 dark:text-rose-300'
                  : status === 'DEGRADED'
                    ? 'bg-card/95 border-amber-500/45 text-amber-600 dark:text-amber-300'
                    : 'bg-card/95 border-border/90 text-muted-foreground hover:text-foreground hover:border-primary/40',
                isSelected && 'ring-2 ring-primary',
              )}
            >
              <span className="font-semibold text-foreground">
                {edge.rpm.toFixed(0)} rpm
              </span>
              <span className="text-border">·</span>
              <span>{formatMs(edge.p95DurationMs)}</span>
              {edge.errorRate > 0 && (
                <>
                  <span className="text-border">·</span>
                  <span className="inline-flex items-center gap-1 font-semibold text-rose-600 dark:text-rose-400">
                    <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
                    {edge.errorRate.toFixed(0)}%
                  </span>
                </>
              )}
            </div>
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
});
