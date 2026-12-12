'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Clock,
  Compass,
  Database,
  History,
  Layers,
  Network,
  Play,
  RefreshCw,
  Rocket,
  Search,
  Server,
  ShieldAlert,
  Sparkles,
  Zap,
} from 'lucide-react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/Badge';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import type { RecentTraceItem } from '@/lib/types';

export interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectTimeRange?: (range: '5m' | '15m' | '1h' | '24h') => void;
  onTriggerScan?: () => void;
  onRefresh?: () => void;
}

export function CommandPalette({
  isOpen,
  onClose,
  onSelectTimeRange,
  onTriggerScan,
  onRefresh,
}: CommandPaletteProps) {
  const router = useRouter();
  const { activeProject } = useAuth();
  const [query, setQuery] = useState('');
  const [recentTraces, setRecentTraces] = useState<RecentTraceItem[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSelectedIndex(0);
      api.getRecentTraces(8, activeProject?.id).then(setRecentTraces).catch(() => {});
    }
  }, [isOpen, activeProject?.id]);

  // Global keydown listener for ⌘K / Ctrl+K
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        if (isOpen) {
          onClose();
        } else {
          // Trigger open if parent passes control or we can handle local state
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Action definitions
  const actions = [
    // Navigation
    {
      id: 'nav-overview',
      category: 'Navigation',
      label: 'System Overview Dashboard',
      shortcut: 'G O',
      icon: Activity,
      onSelect: () => {
        router.push('/');
        onClose();
      },
    },
    {
      id: 'nav-service-map',
      category: 'Navigation',
      label: 'Service Dependency Map',
      shortcut: 'G M',
      icon: Network,
      onSelect: () => {
        router.push('/service-map');
        onClose();
      },
    },
    {
      id: 'nav-incidents',
      category: 'Navigation',
      label: 'Incident Post-Mortem Center',
      shortcut: 'G I',
      icon: ShieldAlert,
      onSelect: () => {
        router.push('/incidents');
        onClose();
      },
    },
    {
      id: 'nav-deployments',
      category: 'Navigation',
      label: 'Cloud Deployments Timeline (Render & Vercel)',
      shortcut: 'G D',
      icon: Rocket,
      onSelect: () => {
        router.push('/deployments');
        onClose();
      },
    },
    {
      id: 'nav-traces',
      category: 'Navigation',
      label: 'Trace Waterfall Explorer',
      shortcut: 'G T',
      icon: Layers,
      onSelect: () => {
        router.push('/traces');
        onClose();
      },
    },

    // Quick Actions
    {
      id: 'act-scan',
      category: 'Telemetry Actions',
      label: 'Trigger Immediate Anomaly Check',
      shortcut: '⌘ R',
      icon: Play,
      onSelect: () => {
        if (onTriggerScan) onTriggerScan();
        onClose();
      },
    },
    {
      id: 'act-refresh',
      category: 'Telemetry Actions',
      label: 'Refresh All Dashboard Metrics',
      shortcut: 'R',
      icon: RefreshCw,
      onSelect: () => {
        if (onRefresh) onRefresh();
        onClose();
      },
    },

    // Time Ranges
    {
      id: 'time-5m',
      category: 'Time Range Windows',
      label: 'Moving Window: Last 5 Minutes',
      shortcut: '5m',
      icon: Clock,
      onSelect: () => {
        if (onSelectTimeRange) onSelectTimeRange('5m');
        onClose();
      },
    },
    {
      id: 'time-15m',
      category: 'Time Range Windows',
      label: 'Moving Window: Last 15 Minutes',
      shortcut: '15m',
      icon: Clock,
      onSelect: () => {
        if (onSelectTimeRange) onSelectTimeRange('15m');
        onClose();
      },
    },
    {
      id: 'time-1h',
      category: 'Time Range Windows',
      label: 'Moving Window: Last 1 Hour',
      shortcut: '1h',
      icon: Clock,
      onSelect: () => {
        if (onSelectTimeRange) onSelectTimeRange('1h');
        onClose();
      },
    },
    {
      id: 'time-24h',
      category: 'Time Range Windows',
      label: 'Moving Window: Last 24 Hours',
      shortcut: '24h',
      icon: Clock,
      onSelect: () => {
        if (onSelectTimeRange) onSelectTimeRange('24h');
        onClose();
      },
    },
  ];

  // Add recent traces dynamically to searchable items
  const traceItems = recentTraces.map((tr) => ({
    id: `trace-${tr.traceId}`,
    category: 'Recent ClickHouse Traces',
    label: `${tr.rootService}: ${tr.rootSpanName}`,
    subLabel: `${tr.traceId.slice(0, 16)}... (${tr.durationMs}ms)`,
    isError: tr.statusCode === 'ERROR',
    icon: Layers,
    onSelect: () => {
      router.push(`/traces?id=${encodeURIComponent(tr.traceId)}`);
      onClose();
    },
  }));

  const allItems = [...actions, ...traceItems];

  const filteredItems = allItems.filter((item) => {
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return (
      item.label.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q) ||
      ('subLabel' in item && (item as any).subLabel.toLowerCase().includes(q))
    );
  });

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % Math.max(filteredItems.length, 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev - 1 + filteredItems.length) % Math.max(filteredItems.length, 1));
    } else if (e.key === 'Enter' && filteredItems[selectedIndex]) {
      e.preventDefault();
      filteredItems[selectedIndex].onSelect();
    }
  };

  return (
    <DialogPrimitive.Root open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          onKeyDown={handleKeyDown}
          className="fixed left-[50%] top-[25%] z-50 w-full max-w-xl translate-x-[-50%] translate-y-[-25%] rounded-2xl border border-border bg-card shadow-2xl overflow-hidden specular-card data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=open]:fade-in-0"
        >
          <DialogPrimitive.Title className="sr-only">
            TracePulse Command Center
          </DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">
            Search telemetry actions, microservices, and recent distributed traces.
          </DialogPrimitive.Description>
          {/* Search Header */}
          <div className="flex items-center px-4 py-3.5 border-b border-border/80 bg-muted/20">
            <Search className="h-4 w-4 text-muted-foreground mr-3 shrink-0" />
            <input
              type="text"
              placeholder="Type a command, page, service, or trace ID..."
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setSelectedIndex(0);
              }}
              autoFocus
              className="w-full bg-transparent text-sm text-foreground placeholder-muted-foreground focus:outline-none font-sans"
            />
            <span className="text-[10px] font-mono text-muted-foreground bg-secondary px-1.5 py-0.5 rounded border border-border/60 shrink-0">
              ESC
            </span>
          </div>

          {/* Results List */}
          <div className="max-h-80 overflow-y-auto p-2 divide-y divide-border/30">
            {filteredItems.length === 0 ? (
              <div className="p-8 text-center text-xs text-muted-foreground">
                No commands or traces matching &quot;{query}&quot;.
              </div>
            ) : (
              filteredItems.map((item, idx) => {
                const Icon = item.icon;
                const isSelected = idx === selectedIndex;

                return (
                  <div
                    key={item.id}
                    onClick={item.onSelect}
                    onMouseEnter={() => setSelectedIndex(idx)}
                    className={cn(
                      'flex items-center justify-between px-3 py-2.5 rounded-lg text-xs cursor-pointer transition-colors select-none',
                      isSelected
                        ? 'bg-primary/15 text-foreground font-medium'
                        : 'text-muted-foreground hover:text-foreground hover:bg-accent/40',
                    )}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={cn(
                          'flex h-7 w-7 items-center justify-center rounded-md border shrink-0',
                          isSelected
                            ? 'bg-primary/20 border-primary/40 text-primary'
                            : 'bg-secondary/60 border-border text-muted-foreground',
                        )}
                      >
                        <Icon className="h-3.5 w-3.5" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-foreground truncate font-medium">
                          {item.label}
                        </div>
                        <div className="text-[10px] text-muted-foreground truncate font-mono">
                          {item.category}
                          {'subLabel' in item && ` • ${(item as any).subLabel}`}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 ml-2">
                      {'shortcut' in item && (
                        <span className="text-[10px] font-mono text-muted-foreground bg-secondary px-1.5 py-0.5 rounded border border-border/60">
                          {item.shortcut}
                        </span>
                      )}
                      {isSelected && (
                        <ArrowRight className="h-3.5 w-3.5 text-primary" />
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Footer Guide */}
          <div className="px-4 py-2 border-t border-border/60 bg-muted/10 text-[10px] font-mono text-muted-foreground flex items-center justify-between">
            <div className="flex items-center gap-3">
              <span>↑↓ Navigate</span>
              <span>↵ Select</span>
              <span>ESC Close</span>
            </div>
            <span className="text-primary font-medium">TracePulse Command Center</span>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
