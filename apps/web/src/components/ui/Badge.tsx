import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 font-medium transition-colors select-none',
  {
    variants: {
      variant: {
        default:
          'bg-secondary text-secondary-foreground border border-border/80',
        secondary:
          'bg-muted/60 text-muted-foreground border border-border/60',
        destructive:
          'bg-destructive/15 text-destructive border border-destructive/30',
        danger:
          'bg-destructive/15 text-destructive border border-destructive/30',
        outline:
          'text-foreground/80 border border-border bg-transparent',
        success:
          'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30',
        warning:
          'bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30',
        info:
          'bg-blue-500/15 text-blue-700 dark:text-blue-400 border border-blue-500/30',
        purple:
          'bg-purple-500/15 text-purple-700 dark:text-purple-300 border border-purple-500/30',
        cyan:
          'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/30',
        p1:
          'bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-500/40 font-semibold shadow-xs shadow-rose-500/10',
        p2:
          'bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/40 font-medium',
        p3:
          'bg-blue-500/20 text-blue-700 dark:text-blue-300 border border-blue-500/40 font-medium',
        telemetry:
          'bg-card text-foreground/90 border border-border/80 font-mono text-[10px]',
      },
      size: {
        default: 'px-2.5 py-0.5 text-xs rounded-full font-sans',
        xs: 'px-2 py-0.5 text-[10px] leading-tight rounded-full font-sans font-medium',
        sm: 'px-2 py-0.5 text-xs rounded-full font-sans',
        md: 'px-2.5 py-1 text-xs rounded-full font-sans font-medium',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {
  pulse?: boolean;
}

function Badge({ className, variant, size, pulse = false, children, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant, size }), className)} {...props}>
      {pulse && (
        <span className="relative flex h-1.5 w-1.5 shrink-0">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-current opacity-75" />
          <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-current" />
        </span>
      )}
      {children}
    </div>
  );
}

export function SeverityBadge({ severity }: { severity?: string }) {
  const s = (severity || 'P3').toUpperCase();
  if (s === 'P1') {
    return (
      <Badge variant="p1" size="xs" pulse className="tracking-wide">
        CRITICAL P1
      </Badge>
    );
  }
  if (s === 'P2') {
    return (
      <Badge variant="p2" size="xs">
        MAJOR P2
      </Badge>
    );
  }
  return (
    <Badge variant="p3" size="xs">
      MODERATE P3
    </Badge>
  );
}

export function IncidentStatusBadge({ status }: { status: string }) {
  const s = status.toUpperCase();
  switch (s) {
    case 'OPEN':
      return (
        <Badge variant="danger" size="xs" pulse>
          OPEN
        </Badge>
      );
    case 'INVESTIGATING':
      return (
        <Badge variant="warning" size="xs" pulse>
          INVESTIGATING
        </Badge>
      );
    case 'RESOLVED':
      return (
        <Badge variant="success" size="xs">
          RESOLVED
        </Badge>
      );
    case 'MUTED':
      return (
        <Badge variant="secondary" size="xs">
          MUTED
        </Badge>
      );
    default:
      return (
        <Badge variant="default" size="xs">
          {s}
        </Badge>
      );
  }
}

export { Badge, badgeVariants };
export default Badge;
