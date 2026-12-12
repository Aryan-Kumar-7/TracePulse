'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Activity,
  ArrowRight,
  Clock,
  FolderPlus,
  Github,
  Key,
  Layers,
  Moon,
  Network,
  Play,
  RefreshCw,
  Rocket,
  Search,
  Settings,
  ShieldAlert,
  Sun,
  User as UserIcon,
  Users,
} from 'lucide-react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { cn } from '@/lib/utils';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useTheme } from '@/lib/theme';
import type { RecentTraceItem } from '@/lib/types';

export interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectTimeRange?: (range: '5m' | '15m' | '1h' | '24h') => void;
  onTriggerScan?: () => void;
  onRefresh?: () => void;
  onCreateProject?: () => void;
}

interface PaletteAction {
  id: string;
  category: string;
  label: string;
  subLabel?: string;
  shortcut?: string;
  isError?: boolean;
  icon: React.ComponentType<{ className?: string }>;
  onSelect: () => void;
}

export function CommandPalette({
  isOpen,
  onClose,
  onSelectTimeRange,
  onTriggerScan,
  onRefresh,
  onCreateProject,
}: CommandPaletteProps) {
  const router = useRouter();
  const { activeProject, user } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [query, setQuery] = useState('');
  const [recentTraces, setRecentTraces] = useState<RecentTraceItem[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setSelectedIndex(0);

    if (!user) {
      setRecentTraces([]);
      return;
    }

    let cancelled = false;
    api
      .getRecentTraces(8, activeProject?.id)
      .then((res) => {
        if (!cancelled) setRecentTraces(res || []);
      })
      .catch(() => {
        if (!cancelled) setRecentTraces([]);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, activeProject?.id, user]);

  const actions = useMemo<PaletteAction[]>(() => {
    const items: PaletteAction[] = [
      {
        id: 'nav-overview',
        category: 'Navigation',
        label: 'System Overview',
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
        label: 'Service Map',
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
        label: 'Incident Center',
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
        label: 'Cloud Deployments',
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
        label: 'Trace Explorer',
        shortcut: 'G T',
        icon: Layers,
        onSelect: () => {
          router.push('/traces');
          onClose();
        },
      },
      {
        id: 'settings-project',
        category: 'Configuration',
        label: 'Project Settings',
        icon: Settings,
        onSelect: () => {
          router.push('/settings/project');
          onClose();
        },
      },
      {
        id: 'settings-api-keys',
        category: 'Configuration',
        label: 'Ingestion API Keys',
        icon: Key,
        onSelect: () => {
          router.push('/settings/api-keys');
          onClose();
        },
      },
      {
        id: 'settings-integrations',
        category: 'Configuration',
        label: 'Integrations (GitHub, Slack, Vercel & Render)',
        icon: Github,
        onSelect: () => {
          router.push('/settings/integrations');
          onClose();
        },
      },
      {
        id: 'settings-users',
        category: 'Configuration',
        label: 'Team & Users',
        icon: Users,
        onSelect: () => {
          router.push('/settings/users');
          onClose();
        },
      },
      {
        id: 'settings-profile',
        category: 'Configuration',
        label: 'My Profile',
        icon: UserIcon,
        onSelect: () => {
          router.push('/settings/profile');
          onClose();
        },
      },
      {
        id: 'act-theme',
        category: 'Workspace Actions',
        label: `Switch to ${theme === 'light' ? 'Dark' : 'Light'} Mode`,
        icon: theme === 'light' ? Moon : Sun,
        onSelect: () => {
          toggleTheme();
          onClose();
        },
      },
    ];

    if (onCreateProject) {
      items.push({
        id: 'act-new-project',
        category: 'Workspace Actions',
        label: 'Create New Project',
        icon: FolderPlus,
        onSelect: () => {
          onClose();
          onCreateProject();
        },
      });
    }

    if (onTriggerScan) {
      items.push({
        id: 'act-scan',
        category: 'Telemetry Actions',
        label: 'Trigger Immediate Anomaly Check',
        icon: Play,
        onSelect: () => {
          onTriggerScan();
          onClose();
        },
      });
    }

    if (onRefresh) {
      items.push({
        id: 'act-refresh',
        category: 'Telemetry Actions',
        label: 'Refresh Dashboard Metrics',
        icon: RefreshCw,
        onSelect: () => {
          onRefresh();
          onClose();
        },
      });
    }

    if (onSelectTimeRange) {
      (['5m', '15m', '1h', '24h'] as const).forEach((range) => {
        items.push({
          id: `time-${range}`,
          category: 'Time Range Windows',
          label: `Moving Window: Last ${range}`,
          shortcut: range,
          icon: Clock,
          onSelect: () => {
            onSelectTimeRange(range);
            onClose();
          },
        });
      });
    }

    return items;
  }, [
    router,
    onClose,
    theme,
    toggleTheme,
    onCreateProject,
    onTriggerScan,
    onRefresh,
    onSelectTimeRange,
  ]);

  const traceItems: PaletteAction[] = useMemo(
    () =>
      recentTraces.map((tr) => ({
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
      })),
    [recentTraces, router, onClose],
  );

  const allItems = useMemo(() => [...actions, ...traceItems], [actions, traceItems]);

  const filteredItems = useMemo(() => {
    if (!query.trim()) return allItems;
    const q = query.toLowerCase();
    return allItems.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        (item.subLabel && item.subLabel.toLowerCase().includes(q)),
    );
  }, [allItems, query]);

  const groupedCategories = useMemo(() => {
    const groups: Array<{ category: string; items: Array<{ item: PaletteAction; flatIdx: number }> }> = [];
    const map = new Map<string, Array<{ item: PaletteAction; flatIdx: number }>>();
    filteredItems.forEach((item, flatIdx) => {
      if (!map.has(item.category)) {
        const arr: Array<{ item: PaletteAction; flatIdx: number }> = [];
        map.set(item.category, arr);
        groups.push({ category: item.category, items: arr });
      }
      map.get(item.category)!.push({ item, flatIdx });
    });
    return groups;
  }, [filteredItems]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % Math.max(filteredItems.length, 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex(
        (prev) => (prev - 1 + filteredItems.length) % Math.max(filteredItems.length, 1),
      );
    } else if (e.key === 'Enter' && filteredItems[selectedIndex]) {
      e.preventDefault();
      filteredItems[selectedIndex].onSelect();
    }
  };

  return (
    <DialogPrimitive.Root open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          onKeyDown={handleKeyDown}
          className="fixed left-[50%] top-[18%] z-[70] w-[calc(100%-2rem)] max-w-xl translate-x-[-50%] rounded-2xl border border-border bg-card shadow-2xl overflow-hidden specular-card data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=open]:fade-in-0"
        >
          <DialogPrimitive.Title className="sr-only">
            TracePulse Command Center
          </DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">
            Search telemetry actions, settings pages, and recent distributed traces.
          </DialogPrimitive.Description>

          {/* Search Header */}
          <div className="flex items-center px-4 py-3.5 border-b border-border/80 bg-muted/20">
            <Search className="h-4 w-4 text-muted-foreground mr-3 shrink-0" />
            <input
              type="text"
              placeholder="Type a command, page, setting, or trace ID..."
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setSelectedIndex(0);
              }}
              autoFocus
              className="w-full bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none font-sans"
            />
            <span className="text-[10px] font-mono text-muted-foreground bg-secondary px-1.5 py-0.5 rounded border border-border/60 shrink-0">
              ESC
            </span>
          </div>

          {/* Results List */}
          <div className="max-h-80 overflow-y-auto px-2 py-2.5 space-y-3">
            {filteredItems.length === 0 ? (
              <div className="p-8 text-center text-xs text-muted-foreground">
                No commands or traces matching &quot;{query}&quot;.
              </div>
            ) : (
              groupedCategories.map((group) => (
                <div key={group.category} className="space-y-0.5">
                  <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {group.category}
                  </div>
                  {group.items.map(({ item, flatIdx }) => {
                    const Icon = item.icon;
                    const isSelected = flatIdx === selectedIndex;

                    return (
                      <button
                        type="button"
                        key={item.id}
                        onClick={item.onSelect}
                        onMouseEnter={() => setSelectedIndex(flatIdx)}
                        className={cn(
                          'w-full text-left flex items-center justify-between px-3 py-2 rounded-lg text-xs cursor-pointer transition-colors select-none',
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
                            <div className="text-foreground truncate font-medium flex items-center gap-1.5">
                              <span className="truncate">{item.label}</span>
                              {item.isError && (
                                <span className="rounded px-1 py-0.5 text-[9px] font-mono font-semibold bg-destructive/15 text-destructive border border-destructive/30 shrink-0">
                                  ERR
                                </span>
                              )}
                            </div>
                            {item.subLabel && (
                              <div className="text-[10px] text-muted-foreground truncate font-mono">
                                {item.subLabel}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 ml-2">
                          {item.shortcut && (
                            <span className="text-[10px] font-mono text-muted-foreground bg-secondary px-1.5 py-0.5 rounded border border-border/60">
                              {item.shortcut}
                            </span>
                          )}
                          {isSelected && <ArrowRight className="h-3.5 w-3.5 text-primary" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              ))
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
