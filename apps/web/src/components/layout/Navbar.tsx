'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Database,
  Github,
  Layers,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  Sparkles,
  Sun,
  Moon,
  Wifi,
  Menu,
  X,
} from 'lucide-react';
import { api } from '@/lib/api';
import type { HealthResponse } from '@/lib/types';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { useTheme } from '@/lib/theme';
import { CommandPalette } from './CommandPalette';

export interface NavbarProps {
  activeTab?: 'overview' | 'incidents' | 'traces' | 'integrations';
  onTabChange?: (tab: 'overview' | 'incidents' | 'traces') => void;
  onRefresh?: () => void;
  isRefreshing?: boolean;
  timeRange?: '5m' | '15m' | '1h' | '24h';
  onTimeRangeChange?: (range: '5m' | '15m' | '1h' | '24h') => void;
  pollingInterval?: number; // in milliseconds (0 for paused)
  onPollingIntervalChange?: (interval: number) => void;
  openIncidentsCount?: number;
}

export function Navbar({
  activeTab,
  onTabChange,
  onRefresh,
  isRefreshing = false,
  timeRange = '5m',
  onTimeRangeChange,
  pollingInterval = 15000,
  onPollingIntervalChange,
  openIncidentsCount = 0,
}: NavbarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [showHealthMenu, setShowHealthMenu] = useState(false);
  const [showPollingMenu, setShowPollingMenu] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const { theme, toggleTheme, mounted } = useTheme();
  const healthMenuRef = useRef<HTMLDivElement>(null);
  const pollingMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const fetchHealth = async () => {
    try {
      setHealthLoading(true);
      const res = await api.getHealth();
      setHealth(res);
    } catch {
      setHealth({
        status: 'degraded',
        timestamp: new Date().toISOString(),
        uptime: 0,
        services: {
          redis: 'down',
          clickhouse: 'down',
          postgres: 'down',
        },
      });
    } finally {
      setHealthLoading(false);
    }
  };

  useEffect(() => {
    fetchHealth();
    const interval = setInterval(fetchHealth, 15000);
    return () => clearInterval(interval);
  }, []);

  // Click outside listener for popovers
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        healthMenuRef.current &&
        !healthMenuRef.current.contains(event.target as Node)
      ) {
        setShowHealthMenu(false);
      }
      if (
        pollingMenuRef.current &&
        !pollingMenuRef.current.contains(event.target as Node)
      ) {
        setShowPollingMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const isHealthy = health?.status === 'healthy';
  const allServicesUp =
    health?.services.redis === 'up' &&
    health?.services.clickhouse === 'up' &&
    health?.services.postgres === 'up';

  interface NavItem {
    id: 'overview' | 'incidents' | 'traces' | 'integrations';
    label: string;
    href: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }

  const navItems: NavItem[] = [
    {
      id: 'overview',
      label: 'System Overview',
      href: '/',
      icon: Activity,
    },
    {
      id: 'incidents',
      label: 'Incident Center',
      href: '/incidents',
      icon: ShieldAlert,
      badge: openIncidentsCount > 0 ? openIncidentsCount : undefined,
    },
    {
      id: 'traces',
      label: 'Trace Waterfall',
      href: '/traces',
      icon: Layers,
    },
    {
      id: 'integrations',
      label: 'Integrations',
      href: '/settings/integrations',
      icon: Github,
    },
  ];

  const timeRanges = [
    { id: '5m', label: '5m' },
    { id: '15m', label: '15m' },
    { id: '1h', label: '1h' },
    { id: '24h', label: '24h' },
  ] as const;

  const isLive = pollingInterval > 0;
  const pollingLabel =
    pollingInterval === 0
      ? 'Paused'
      : `${Math.round(pollingInterval / 1000)}s`;

  return (
    <header className="sticky top-0 z-40 flex h-14 items-center justify-between border-b border-border/80 bg-background/80 px-4 sm:px-6 backdrop-blur-md specular-card-subtle">
      {/* Brand & Left Navigation */}
      <div className="flex items-center gap-5 lg:gap-8">
        <Link href="/" className="flex items-center gap-2.5 group select-none">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-tr from-blue-600 via-indigo-600 to-cyan-500 shadow-sm shadow-blue-500/25 border border-white/20 group-hover:scale-105 transition-transform">
            <Activity className="h-4 w-4 text-white" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold tracking-tight text-foreground group-hover:text-primary transition-colors">
                TracePulse
              </span>
              <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary border border-primary/20 font-mono">
                OTel
              </span>
            </div>
          </div>
        </Link>

        {/* Tab Navigation */}
        <nav className="hidden md:flex items-center gap-1 rounded-lg bg-secondary/80 p-0.5 border border-border/60">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isSelected = activeTab
              ? activeTab === item.id
              : pathname === item.href ||
                (item.href !== '/' && pathname.startsWith(item.href));

            return (
              <Link
                key={item.id}
                href={item.href}
                className={cn(
                  'flex items-center gap-2 px-3 py-1 text-xs font-medium rounded-md transition-all duration-150 select-none',
                  isSelected
                    ? 'bg-card text-foreground shadow-xs border border-border'
                    : 'text-muted-foreground hover:text-foreground hover:bg-accent/40',
                )}
              >
                <Icon className={cn('h-3.5 w-3.5', isSelected && 'text-primary')} />
                <span>{item.label}</span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="rounded-full bg-rose-500/20 text-rose-600 dark:text-rose-300 border border-rose-500/30 px-1.5 py-0.5 text-[10px] font-mono font-bold animate-pulse">
                    {item.badge}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
      </div>

      {/* Right Controls: Time-Range, Polling, Refresh, Health */}
      <div className="flex items-center gap-2 sm:gap-3">
        {/* Command Palette Trigger */}
        <button
          onClick={() => setCommandOpen(true)}
          className="hidden md:flex items-center gap-2 h-7 px-2.5 rounded-lg border border-border bg-secondary/60 text-xs text-muted-foreground hover:text-foreground hover:bg-secondary hover:border-border transition-colors select-none"
          title="Search telemetry commands and traces (⌘K)"
        >
          <Search className="h-3 w-3" />
          <span className="text-[11px] font-sans">Search...</span>
          <kbd className="text-[9px] font-mono bg-card px-1.5 py-0.5 rounded border border-border text-muted-foreground">
            ⌘K
          </kbd>
        </button>
        {/* Time-Range Selector */}
        {onTimeRangeChange && (
          <div className="flex items-center rounded-lg bg-secondary/80 p-0.5 border border-border/60">
            {timeRanges.map((tr) => (
              <button
                key={tr.id}
                onClick={() => onTimeRangeChange(tr.id)}
                className={cn(
                  'px-2 py-0.5 text-[11px] font-medium font-mono rounded transition-colors',
                  timeRange === tr.id
                    ? 'bg-card text-foreground border border-border shadow-xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
                title={`Filter telemetry for last ${tr.label}`}
              >
                {tr.label}
              </button>
            ))}
          </div>
        )}

        {/* Live Auto-Refresh Controller */}
        {onPollingIntervalChange && (
          <div className="relative" ref={pollingMenuRef}>
            <button
              onClick={() => setShowPollingMenu(!showPollingMenu)}
              className={cn(
                'flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[11px] font-medium transition-all',
                isLive
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/15'
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400 hover:bg-amber-500/15',
              )}
              title="Configure live telemetry auto-refresh interval"
            >
              <span className="relative flex h-1.5 w-1.5">
                {isLive && (
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                )}
                <span
                  className={cn(
                    'relative inline-flex rounded-full h-1.5 w-1.5',
                    isLive ? 'bg-emerald-500' : 'bg-amber-500',
                  )}
                />
              </span>
              <span className="font-mono">Live: {pollingLabel}</span>
            </button>

            {showPollingMenu && (
              <div className="absolute right-0 mt-1.5 w-44 rounded-xl border border-border bg-popover p-1.5 shadow-2xl z-50 animate-in fade-in-50 zoom-in-95 text-xs">
                <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground border-b border-border/60 mb-1">
                  Auto-Refresh Interval
                </div>
                {[
                  { value: 5000, label: '5s (Rapid Chaos)' },
                  { value: 15000, label: '15s (Default)' },
                  { value: 30000, label: '30s (Conservative)' },
                  { value: 0, label: 'Paused' },
                ].map((opt) => (
                  <button
                    key={opt.value}
                    onClick={() => {
                      onPollingIntervalChange(opt.value);
                      setShowPollingMenu(false);
                    }}
                    className={cn(
                      'w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-left transition-colors',
                      pollingInterval === opt.value
                        ? 'bg-primary/15 text-primary font-medium'
                        : 'text-muted-foreground hover:text-foreground hover:bg-accent',
                    )}
                  >
                    <span>{opt.label}</span>
                    {pollingInterval === opt.value && (
                      <CheckCircle2 className="h-3 w-3 text-primary" />
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Manual Refresh Button */}
        {onRefresh && (
          <Button
            variant="outline"
            size="sm"
            onClick={onRefresh}
            disabled={isRefreshing}
            className="h-7 px-2.5 text-xs text-muted-foreground hover:text-foreground"
            title="Refresh metrics immediately"
          >
            <RefreshCw
              className={cn(
                'h-3 w-3 text-muted-foreground',
                isRefreshing && 'animate-spin text-primary',
              )}
            />
            <span className="hidden sm:inline ml-1.5">Refresh</span>
          </Button>
        )}

        {/* Light / Dark Mode Toggle */}
        <Button
          variant="outline"
          size="icon-sm"
          onClick={toggleTheme}
          className="h-7 w-7 text-muted-foreground hover:text-foreground cursor-pointer"
          title={
            mounted
              ? `Current: ${theme === 'light' ? 'Light' : 'Dark'} Mode (Click to switch to ${theme === 'light' ? 'Dark' : 'Light'})`
              : 'Toggle Light/Dark Theme'
          }
          aria-label="Toggle theme"
        >
          {mounted && theme === 'dark' ? (
            <Sun className="h-3.5 w-3.5 text-amber-400 transition-transform duration-200 hover:rotate-45" />
          ) : (
            <Moon className="h-3.5 w-3.5 text-slate-700 transition-transform duration-200 hover:-rotate-12" />
          )}
        </Button>

        {/* System Health Dropdown Badge */}
        <div className="relative" ref={healthMenuRef}>
          <button
            onClick={() => setShowHealthMenu(!showHealthMenu)}
            className={cn(
              'flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-all shadow-xs select-none',
              isHealthy && allServicesUp
                ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/15'
                : 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400 hover:bg-amber-500/15',
            )}
            title="Click to view distributed infrastructure status"
          >
            <span className="relative flex h-1.5 w-1.5">
              <span
                className={cn(
                  'animate-ping absolute inline-flex h-full w-full rounded-full opacity-75',
                  isHealthy && allServicesUp ? 'bg-emerald-400' : 'bg-amber-400',
                )}
              />
              <span
                className={cn(
                  'relative inline-flex rounded-full h-1.5 w-1.5',
                  isHealthy && allServicesUp ? 'bg-emerald-500' : 'bg-amber-500',
                )}
              />
            </span>
            <span className="hidden sm:inline">
              {healthLoading
                ? 'Checking...'
                : isHealthy && allServicesUp
                  ? 'Operational'
                  : 'Degraded'}
            </span>
          </button>

          {/* Health Popover Details */}
          {showHealthMenu && (
            <div className="absolute right-0 mt-2 w-72 rounded-xl border border-border bg-popover/95 p-3.5 shadow-xl backdrop-blur-md z-50 animate-in fade-in-50 zoom-in-95 text-xs specular-card">
              <div className="flex items-center justify-between pb-2.5 border-b border-border/60">
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-emerald-500" />
                  <span className="text-xs font-semibold text-foreground font-sans">
                    Infrastructure Health
                  </span>
                </div>
                <span className="text-[10px] text-muted-foreground font-mono bg-secondary/80 px-1.5 py-0.5 rounded border border-border/40">
                  :4000
                </span>
              </div>

              <div className="mt-2.5 space-y-2">
                <div className="flex items-center justify-between py-0.5 text-xs">
                  <div className="flex items-center gap-2 text-foreground font-sans font-medium">
                    <Database className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400 shrink-0" />
                    <span>ClickHouse MergeTree</span>
                  </div>
                  <span
                    className={cn(
                      'inline-flex items-center gap-1.5 text-[10px] font-sans font-medium px-2 py-0.5 rounded-full border',
                      health?.services.clickhouse === 'up'
                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20'
                        : 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/20',
                    )}
                  >
                    <span
                      className={cn(
                        'h-1.5 w-1.5 rounded-full',
                        health?.services.clickhouse === 'up' ? 'bg-emerald-500' : 'bg-rose-500',
                      )}
                    />
                    {health?.services.clickhouse === 'up' ? 'UP' : 'DOWN'}
                  </span>
                </div>

                <div className="flex items-center justify-between py-0.5 text-xs">
                  <div className="flex items-center gap-2 text-foreground font-sans font-medium">
                    <Radio className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                    <span>Redis Stream Buffer</span>
                  </div>
                  <span
                    className={cn(
                      'inline-flex items-center gap-1.5 text-[10px] font-sans font-medium px-2 py-0.5 rounded-full border',
                      health?.services.redis === 'up'
                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20'
                        : 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/20',
                    )}
                  >
                    <span
                      className={cn(
                        'h-1.5 w-1.5 rounded-full',
                        health?.services.redis === 'up' ? 'bg-emerald-500' : 'bg-rose-500',
                      )}
                    />
                    {health?.services.redis === 'up' ? 'UP' : 'DOWN'}
                  </span>
                </div>

                <div className="flex items-center justify-between py-0.5 text-xs">
                  <div className="flex items-center gap-2 text-foreground font-sans font-medium">
                    <Server className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span>PostgreSQL Prisma</span>
                  </div>
                  <span
                    className={cn(
                      'inline-flex items-center gap-1.5 text-[10px] font-sans font-medium px-2 py-0.5 rounded-full border',
                      health?.services.postgres === 'up'
                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20'
                        : 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/20',
                    )}
                  >
                    <span
                      className={cn(
                        'h-1.5 w-1.5 rounded-full',
                        health?.services.postgres === 'up' ? 'bg-emerald-500' : 'bg-rose-500',
                      )}
                    />
                    {health?.services.postgres === 'up' ? 'UP' : 'DOWN'}
                  </span>
                </div>
              </div>

              <div className="mt-3 pt-2.5 border-t border-border/60 text-[11px] text-muted-foreground flex justify-between items-center font-sans">
                <span>Polling every 15s</span>
                <button
                  onClick={fetchHealth}
                  className="text-primary hover:text-primary/80 transition-colors font-medium cursor-pointer"
                >
                  Ping now
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Mobile Hamburger Toggle */}
        <button
          onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          className="flex md:hidden items-center justify-center h-7 w-7 rounded-lg border border-border bg-secondary/80 text-muted-foreground hover:text-foreground transition-colors"
          aria-label="Toggle mobile navigation menu"
        >
          {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
        </button>
      </div>

      {/* Mobile Slide-Down Navigation Menu */}
      {mobileMenuOpen && (
        <div className="md:hidden absolute top-14 left-0 right-0 bg-background/95 backdrop-blur-md border-b border-border shadow-xl p-3 space-y-1 z-50 animate-in slide-in-from-top-2">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isSelected = activeTab
              ? activeTab === item.id
              : pathname === item.href ||
                (item.href !== '/' && pathname.startsWith(item.href));

            return (
              <Link
                key={item.id}
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className={cn(
                  'flex items-center justify-between px-3 py-2 text-xs font-medium rounded-lg transition-colors',
                  isSelected
                    ? 'bg-primary/10 text-primary border border-primary/20'
                    : 'text-muted-foreground hover:text-foreground hover:bg-accent/40',
                )}
              >
                <div className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4" />
                  <span>{item.label}</span>
                </div>
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="rounded-full bg-rose-500/20 text-rose-600 dark:text-rose-300 border border-rose-500/30 px-1.5 py-0.5 text-[10px] font-mono font-bold">
                    {item.badge}
                  </span>
                )}
              </Link>
            );
          })}
        </div>
      )}

      {/* Global Command Palette (⌘K) */}
      <CommandPalette
        isOpen={commandOpen}
        onClose={() => setCommandOpen(false)}
        onSelectTimeRange={onTimeRangeChange}
        onRefresh={onRefresh}
      />
    </header>
  );
}
