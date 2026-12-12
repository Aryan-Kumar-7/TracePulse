import React from 'react';
import { ArrowDownRight, ArrowUpRight, LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Card } from '@/components/ui/card';

export interface MetricStatCardProps {
  title: string;
  value: string;
  subtitle?: string;
  icon: LucideIcon;
  iconColor?: string;
  trend?: {
    label: string;
    isPositive?: boolean;
    isNeutral?: boolean;
  };
  delta?: {
    value: string;
    isPositive?: boolean;
  };
  sparkline?: number[];
  sparklineColor?: string;
  status?: 'normal' | 'warning' | 'critical';
}

function MicroSparkline({
  data,
  color = '#3b82f6',
}: {
  data: number[];
  color?: string;
}) {
  if (!data || data.length < 2) return null;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;
  const width = 76;
  const height = 22;

  const points = data.map((val, idx) => {
    const x = (idx / (data.length - 1)) * width;
    const y = height - ((val - min) / range) * (height - 6) - 3;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const pathD = `M ${points.join(' L ')}`;
  const areaD = `M ${points.join(' L ')} L ${width},${height} L 0,${height} Z`;
  const gradId = `spark-${Math.abs(color.split('').reduce((a, b) => ((a << 5) - a + b.charCodeAt(0)) | 0, 0))}`;

  return (
    <svg
      width={width}
      height={height}
      className="overflow-visible shrink-0 opacity-80 group-hover:opacity-100 transition-opacity"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.3" />
          <stop offset="100%" stopColor={color} stopOpacity="0.0" />
        </linearGradient>
      </defs>
      <path d={areaD} fill={`url(#${gradId})`} />
      <path
        d={pathD}
        fill="none"
        stroke={color}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function MetricStatCard({
  title,
  value,
  subtitle,
  icon: Icon,
  iconColor = 'text-primary',
  trend,
  delta,
  sparkline,
  sparklineColor = '#3b82f6',
  status = 'normal',
}: MetricStatCardProps) {
  const statusStyles = {
    normal: 'border-border/80 hover:border-border',
    warning: 'border-amber-500/40 bg-amber-500/[0.04]',
    critical: 'border-rose-500/40 bg-rose-500/[0.04]',
  }[status];

  return (
    <Card
      className={cn(
        'group relative overflow-hidden rounded-xl p-5 backdrop-blur-[2px] transition-all duration-200 hover:shadow-md flex flex-col justify-between specular-card',
        statusStyles,
      )}
    >
      <div>
        <div className="flex items-start justify-between gap-2 mb-3 min-h-[28px]">
          <span className="text-xs font-medium text-muted-foreground font-sans tracking-normal leading-snug">
            {title}
          </span>
          <div
            className={cn(
              'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-secondary/80 text-foreground transition-transform group-hover:scale-105',
              iconColor,
            )}
          >
            <Icon className="h-3.5 w-3.5" />
          </div>
        </div>

        <div className="flex items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-2 flex-wrap">
            <span className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground font-sans tabular-nums">
              {value}
            </span>
            {delta && (
              <span
                className={cn(
                  'text-xs font-sans font-medium flex items-center',
                  delta.isPositive
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400',
                )}
              >
                {delta.isPositive ? (
                  <ArrowUpRight className="h-3 w-3 inline mr-0.5" />
                ) : (
                  <ArrowDownRight className="h-3 w-3 inline mr-0.5" />
                )}
                {delta.value}
              </span>
            )}
          </div>

          {sparkline && sparkline.length > 1 && (
            <div className="hidden sm:block">
              <MicroSparkline data={sparkline} color={sparklineColor} />
            </div>
          )}
        </div>
      </div>

      <div className="mt-4 pt-3 border-t border-border/50 flex flex-wrap items-center justify-between gap-2 text-xs">
        {subtitle && (
          <p className="text-muted-foreground leading-relaxed text-[11px] font-sans">
            {subtitle}
          </p>
        )}
        {trend && (
          <span
            className={cn(
              'text-[11px] font-sans font-medium px-2 py-0.5 rounded-full border shrink-0',
              trend.isNeutral
                ? 'bg-secondary text-muted-foreground border-border/60'
                : trend.isPositive
                  ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20'
                  : 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/20',
            )}
          >
            {trend.label}
          </span>
        )}
      </div>

      {/* Subtle specular glow corner */}
      <div className="absolute -right-6 -bottom-6 h-16 w-16 rounded-full bg-primary/5 blur-xl pointer-events-none group-hover:bg-primary/10 transition-colors" />
    </Card>
  );
}
