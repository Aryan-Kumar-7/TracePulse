'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Activity,
  Check,
  ChevronDown,
  Database,
  Github,
  Key,
  Layers,
  Loader2,
  LogOut,
  Menu,
  Moon,
  Network,
  Plus,
  Radio,
  RefreshCw,
  Rocket,
  Search,
  Server,
  Settings,
  ShieldAlert,
  Sun,
  User as UserIcon,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { useTheme } from '@/lib/theme';
import { api } from '@/lib/api';
import { acquireScrollLock } from '@/lib/scroll-lock';
import type { HealthResponse } from '@/lib/types';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { useToast } from '@/components/ui/Toast';
import { CommandPalette } from './CommandPalette';
import { NotificationBell } from './NotificationBell';

const ROUTE_TITLES: Record<string, string> = {
  '/': 'System Overview',
  '/service-map': 'Service Map',
  '/incidents': 'Incident Center',
  '/deployments': 'Cloud Deployments',
  '/traces': 'Trace Explorer',
  '/settings/project': 'Project Settings',
  '/settings/api-keys': 'Ingestion API Keys',
  '/settings/integrations': 'Integrations',
  '/settings/users': 'Team & Users',
  '/settings/profile': 'My Profile',
};

function slugifyProjectName(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const {
    user,
    projects,
    activeProject,
    setActiveProject,
    logout,
    createProject,
    isLoading,
  } = useAuth();
  const { theme, toggleTheme, mounted } = useTheme();
  const { toast } = useToast();

  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [newProjectSlug, setNewProjectSlug] = useState('');
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(false);
  const [isCreatingProject, setIsCreatingProject] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [showHealthMenu, setShowHealthMenu] = useState(false);

  const projectMenuRef = useRef<HTMLDivElement>(null);
  const healthMenuRef = useRef<HTMLDivElement>(null);

  const isAuthPage =
    pathname.startsWith('/login') ||
    pathname.startsWith('/register') ||
    pathname.startsWith('/auth');

  // Single global Cmd+K / Ctrl+K shortcut listener
  useEffect(() => {
    if (isAuthPage) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isAuthPage]);

  // Fetch healthcheck status only when authenticated on app routes
  const fetchHealth = useCallback(async () => {
    if (!user) return;
    try {
      const res = await api.getHealth();
      setHealth(res);
    } catch {
      setHealth({
        status: 'degraded',
        timestamp: new Date().toISOString(),
        uptime: 0,
        services: { redis: 'down', clickhouse: 'down', postgres: 'down' },
      });
    } finally {
      setHealthLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (!user) {
      setHealth(null);
      setHealthLoading(true);
      setShowHealthMenu(false);
      setProjectMenuOpen(false);
      return;
    }
    if (!isAuthPage) {
      fetchHealth();
      const interval = setInterval(fetchHealth, 20000);
      return () => clearInterval(interval);
    }
  }, [isAuthPage, user, fetchHealth]);

  // Click outside & Escape listeners for dropdowns
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (projectMenuRef.current && !projectMenuRef.current.contains(e.target as Node)) {
        setProjectMenuOpen(false);
      }
      if (healthMenuRef.current && !healthMenuRef.current.contains(e.target as Node)) {
        setShowHealthMenu(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setProjectMenuOpen(false);
        setShowHealthMenu(false);
        setMobileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleEscape);
    };
  }, []);

  // Scroll lock when mobile navigation sheet is open
  useEffect(() => {
    if (!mobileMenuOpen) return;
    return acquireScrollLock();
  }, [mobileMenuOpen]);

  // Close mobile sidebar on route change
  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  if (isAuthPage) {
    return <>{children}</>;
  }

  // Prevent unauthenticated flash or premature protected-route API fetches while redirecting
  if (isLoading || !user) {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-tr from-blue-600 via-indigo-600 to-cyan-500 shadow-md shadow-blue-500/20 border border-primary/20">
            <Activity className="h-5 w-5 text-white" />
          </div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
            <span>{isLoading ? 'Loading workspace...' : 'Redirecting to sign in...'}</span>
          </div>
        </div>
      </div>
    );
  }

  const openCreateModal = () => {
    setNewProjectName('');
    setNewProjectSlug('');
    setSlugManuallyEdited(false);
    setCreateError(null);
    setProjectMenuOpen(false);
    setMobileMenuOpen(false);
    setCreateModalOpen(true);
  };

  const handleCreateProjectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = newProjectName.trim();
    const trimmedSlug = newProjectSlug.trim();

    if (!trimmedName) {
      setCreateError('Project name is required.');
      return;
    }
    if (trimmedSlug && !/^[a-z0-9-]+$/.test(trimmedSlug)) {
      setCreateError('Project slug may only contain lowercase letters, numbers, and hyphens.');
      return;
    }

    try {
      setIsCreatingProject(true);
      setCreateError(null);
      const created = await createProject(trimmedName, trimmedSlug || undefined);
      setCreateModalOpen(false);
      toast({
        variant: 'success',
        title: `Project "${created.name}" created`,
        description: 'Switched active workspace and provisioned default ingestion key.',
      });
    } catch (err: any) {
      setCreateError(err?.message || 'Failed to create project.');
    } finally {
      setIsCreatingProject(false);
    }
  };

  const navItems = [
    { label: 'System Overview', href: '/', icon: Activity },
    { label: 'Service Map', href: '/service-map', icon: Network },
    { label: 'Incident Center', href: '/incidents', icon: ShieldAlert },
    { label: 'Cloud Deployments', href: '/deployments', icon: Rocket },
    { label: 'Trace Explorer', href: '/traces', icon: Layers },
  ];

  const settingsItems = [
    { label: 'Project Settings', href: '/settings/project', icon: Settings },
    { label: 'Ingestion API Keys', href: '/settings/api-keys', icon: Key },
    { label: 'Integrations', href: '/settings/integrations', icon: Github },
    { label: 'Team & Users', href: '/settings/users', icon: Users },
    { label: 'My Profile', href: '/settings/profile', icon: UserIcon },
  ];

  const isRouteActive = (href: string) =>
    href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);

  const pageTitle =
    ROUTE_TITLES[pathname] ||
    pathname
      .replace(/^\//, '')
      .split('/')
      .map((seg) => seg.replace(/-/g, ' '))
      .join(' / ');

  const isHealthy = health?.status === 'healthy';
  const allServicesUp =
    health?.services.redis === 'up' &&
    health?.services.clickhouse === 'up' &&
    health?.services.postgres === 'up';

  const userInitials =
    user.name
      ?.split(' ')
      .map((n) => n[0])
      .join('')
      .toUpperCase()
      .slice(0, 2) ||
    user.email?.slice(0, 2).toUpperCase() ||
    'TP';

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col md:flex-row">
      {/* ========================================================= */}
      {/* DESKTOP PERSISTENT LEFT SIDEBAR                           */}
      {/* ========================================================= */}
      <aside className="hidden md:flex flex-col w-64 border-r border-border/80 bg-card/60 backdrop-blur-xl shrink-0 h-screen sticky top-0 z-30 select-none">
        {/* Brand & Project Switcher Dropdown */}
        <div className="p-3 border-b border-border/60">
          <Link href="/" className="flex items-center gap-2.5 px-2 py-1.5 mb-2 group">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-tr from-blue-600 via-indigo-600 to-cyan-500 shadow-sm shadow-blue-500/25 border border-primary/20 group-hover:scale-105 transition-transform">
              <Activity className="h-4 w-4 text-white" />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-bold tracking-tight text-foreground font-sans">
                TracePulse
              </span>
              <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[9px] font-semibold text-primary border border-primary/20 font-mono leading-none">
                OTel
              </span>
            </div>
          </Link>

          {/* Project Switcher Dropdown Trigger */}
          <div className="relative" ref={projectMenuRef}>
            <button
              type="button"
              onClick={() => setProjectMenuOpen((prev) => !prev)}
              aria-expanded={projectMenuOpen}
              aria-haspopup="listbox"
              className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-border/80 bg-secondary/60 hover:bg-secondary hover:border-foreground/20 transition-all text-left"
            >
              <div className="flex items-center gap-2 min-w-0">
                <div className="flex h-5 w-5 items-center justify-center rounded bg-primary/15 text-primary text-[10px] font-bold shrink-0">
                  {activeProject?.name?.slice(0, 1).toUpperCase() || 'P'}
                </div>
                <div className="truncate">
                  <div className="text-xs font-semibold text-foreground truncate leading-tight">
                    {activeProject?.name || 'Select Project'}
                  </div>
                  <div className="text-[10px] text-muted-foreground font-mono truncate leading-tight">
                    {activeProject?.slug || 'no-project'}
                  </div>
                </div>
              </div>
              <ChevronDown
                className={cn(
                  'h-3.5 w-3.5 text-muted-foreground shrink-0 transition-transform',
                  projectMenuOpen && 'rotate-180',
                )}
              />
            </button>

            {/* Project Switcher Dropdown Menu */}
            {projectMenuOpen && (
              <div className="absolute top-full left-0 mt-1.5 w-60 rounded-xl border border-border bg-popover p-1.5 shadow-2xl z-50 text-xs animate-in fade-in-0 zoom-in-95 specular-card">
                <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground border-b border-border/60 mb-1">
                  Projects ({projects.length})
                </div>
                <div className="max-h-52 overflow-y-auto space-y-0.5">
                  {projects.map((proj) => {
                    const isSelected = activeProject?.id === proj.id;
                    return (
                      <button
                        type="button"
                        key={proj.id}
                        onClick={() => {
                          setActiveProject(proj);
                          setProjectMenuOpen(false);
                        }}
                        className={cn(
                          'w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-left transition-colors',
                          isSelected
                            ? 'bg-primary/15 text-primary font-medium'
                            : 'text-muted-foreground hover:text-foreground hover:bg-accent',
                        )}
                      >
                        <div className="truncate">
                          <div className="text-xs truncate">{proj.name}</div>
                          <div className="text-[10px] font-mono text-muted-foreground truncate">
                            {proj.slug}
                          </div>
                        </div>
                        {isSelected && <Check className="h-3.5 w-3.5 text-primary shrink-0" />}
                      </button>
                    );
                  })}
                </div>

                <div className="mt-1 pt-1 border-t border-border/60">
                  <button
                    type="button"
                    onClick={openCreateModal}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-primary hover:bg-primary/10 transition-colors text-xs font-medium"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Create New Project</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Navigation Section */}
        <div className="flex-1 overflow-y-auto px-3 py-3 space-y-6">
          <div>
            <div className="px-2 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Observability
            </div>
            <nav className="space-y-0.5">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isSelected = isRouteActive(item.href);

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(
                      'flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors',
                      isSelected
                        ? 'bg-primary/15 text-primary border border-primary/20 shadow-sm'
                        : 'text-muted-foreground hover:text-foreground hover:bg-accent/50 border border-transparent',
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <div>
            <div className="px-2 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Configuration
            </div>
            <nav className="space-y-0.5">
              {settingsItems.map((item) => {
                const Icon = item.icon;
                const isSelected = isRouteActive(item.href);

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(
                      'flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors',
                      isSelected
                        ? 'bg-primary/15 text-primary border border-primary/20 shadow-sm'
                        : 'text-muted-foreground hover:text-foreground hover:bg-accent/50 border border-transparent',
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>
        </div>

        {/* Bottom User Footer */}
        <div className="p-3 border-t border-border/60 bg-muted/20">
          <div className="flex items-center justify-between gap-2 p-1.5 rounded-xl border border-border/50 bg-card/60">
            <Link
              href="/settings/profile"
              className="flex items-center gap-2 min-w-0 hover:opacity-80 transition-opacity cursor-pointer group"
              title="View your user profile and settings"
            >
              {user.avatarUrl ? (
                <img
                  src={user.avatarUrl}
                  alt={user.name || 'User avatar'}
                  className="h-7 w-7 rounded-full border border-border/80 object-cover shrink-0"
                />
              ) : (
                <div className="h-7 w-7 rounded-full bg-gradient-to-tr from-blue-600 to-indigo-600 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                  {userInitials}
                </div>
              )}
              <div className="truncate">
                <div className="text-xs font-semibold text-foreground truncate leading-tight group-hover:text-primary transition-colors">
                  {user.name || user.email?.split('@')[0] || 'User'}
                </div>
                <div className="text-[10px] text-muted-foreground truncate leading-tight">
                  {user.email || ''}
                </div>
              </div>
            </Link>

            <div className="flex items-center gap-1 shrink-0">
              <Link
                href="/settings/users"
                className="rounded bg-secondary px-1.5 py-0.5 text-[9px] font-mono font-semibold text-muted-foreground border border-border/60 hover:text-foreground hover:bg-accent transition-colors"
                title="Manage team roles"
              >
                {user.role || 'ADMIN'}
              </Link>
              <button
                type="button"
                onClick={logout}
                className="h-7 w-7 flex items-center justify-center rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
                title="Log out"
                aria-label="Log out"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* ========================================================= */}
      {/* MAIN CONTENT AREA & TOP BAR                               */}
      {/* ========================================================= */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header Bar */}
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-border/80 bg-background/85 px-4 sm:px-6 backdrop-blur-md">
          {/* Mobile hamburger & Breadcrumb */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="md:hidden flex items-center justify-center h-8 w-8 rounded-lg border border-border bg-secondary/60 text-muted-foreground hover:text-foreground shrink-0"
              aria-label="Toggle navigation menu"
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>

            <div className="flex items-center gap-2 text-xs min-w-0">
              <span className="text-muted-foreground font-mono hidden sm:inline truncate max-w-[180px]">
                {activeProject?.name || 'TracePulse'}
              </span>
              <span className="text-border hidden sm:inline">/</span>
              <span className="font-semibold text-foreground truncate">{pageTitle}</span>
            </div>
          </div>

          {/* Right Controls: Command Palette, Notifications, Theme, Health */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            {/* Mobile Command Palette Icon Button */}
            <Button
              variant="outline"
              size="icon-sm"
              onClick={() => setCommandOpen(true)}
              className="sm:hidden h-7 w-7 text-muted-foreground hover:text-foreground"
              aria-label="Open command search"
              title="Search commands and traces"
            >
              <Search className="h-3.5 w-3.5" />
            </Button>

            {/* Desktop Command Palette Trigger */}
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              className="hidden sm:flex items-center gap-2 h-7 px-2.5 rounded-lg border border-border bg-secondary/60 text-xs text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
              title="Search telemetry commands and traces (⌘K)"
            >
              <Search className="h-3 w-3" />
              <span className="text-[11px] font-sans">Search...</span>
              <kbd className="text-[9px] font-mono bg-card px-1.5 py-0.5 rounded border border-border text-muted-foreground">
                ⌘K
              </kbd>
            </button>

            {/* In-App Notifications Bell */}
            <NotificationBell />

            {/* Light / Dark Mode Toggle */}
            <Button
              variant="outline"
              size="icon-sm"
              onClick={toggleTheme}
              className="h-7 w-7 text-muted-foreground hover:text-foreground cursor-pointer"
              title={
                mounted
                  ? `Switch to ${theme === 'light' ? 'Dark' : 'Light'} Mode`
                  : 'Toggle theme'
              }
              aria-label="Toggle theme"
            >
              {mounted && theme === 'dark' ? (
                <Sun className="h-3.5 w-3.5 text-amber-400" />
              ) : (
                <Moon className="h-3.5 w-3.5 text-foreground/80" />
              )}
            </Button>

            {/* Infrastructure Health Popover */}
            <div className="relative" ref={healthMenuRef}>
              <button
                type="button"
                onClick={() => setShowHealthMenu((prev) => !prev)}
                aria-expanded={showHealthMenu}
                className={cn(
                  'flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-all shadow-sm',
                  healthLoading
                    ? 'border-border bg-secondary/60 text-muted-foreground'
                    : isHealthy && allServicesUp
                      ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                      : 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400',
                )}
                title="Infrastructure Health Status"
              >
                <span className="relative flex h-1.5 w-1.5">
                  {!healthLoading && (
                    <span
                      className={cn(
                        'animate-ping absolute inline-flex h-full w-full rounded-full opacity-75',
                        isHealthy && allServicesUp ? 'bg-emerald-400' : 'bg-amber-400',
                      )}
                    />
                  )}
                  <span
                    className={cn(
                      'relative inline-flex rounded-full h-1.5 w-1.5',
                      healthLoading
                        ? 'bg-muted-foreground'
                        : isHealthy && allServicesUp
                          ? 'bg-emerald-500'
                          : 'bg-amber-500',
                    )}
                  />
                </span>
                <span className="hidden sm:inline">
                  {healthLoading
                    ? 'Health'
                    : isHealthy && allServicesUp
                      ? 'Operational'
                      : 'Degraded'}
                </span>
              </button>

              {showHealthMenu && (
                <div className="fixed left-3 right-3 top-16 sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-72 rounded-xl border border-border bg-popover/95 p-3.5 shadow-xl backdrop-blur-md z-50 text-xs specular-card">
                  <div className="flex items-center justify-between pb-2 border-b border-border/60">
                    <span className="font-semibold text-foreground">Infrastructure</span>
                    <button
                      type="button"
                      onClick={fetchHealth}
                      className="inline-flex items-center gap-1 text-[10px] font-medium text-primary hover:underline"
                    >
                      <RefreshCw className="h-3 w-3" />
                      <span>Ping</span>
                    </button>
                  </div>
                  <div className="mt-2.5 space-y-2 text-xs">
                    <div className="flex justify-between items-center">
                      <span className="flex items-center gap-1.5 text-foreground">
                        <Database className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
                        ClickHouse
                      </span>
                      <span
                        className={cn(
                          'px-1.5 py-0.5 text-[10px] rounded font-mono font-semibold',
                          health?.services.clickhouse === 'up'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                            : 'bg-rose-500/15 text-rose-700 dark:text-rose-400',
                        )}
                      >
                        {health?.services.clickhouse === 'up' ? 'UP' : 'DOWN'}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="flex items-center gap-1.5 text-foreground">
                        <Radio className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                        Redis Streams
                      </span>
                      <span
                        className={cn(
                          'px-1.5 py-0.5 text-[10px] rounded font-mono font-semibold',
                          health?.services.redis === 'up'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                            : 'bg-rose-500/15 text-rose-700 dark:text-rose-400',
                        )}
                      >
                        {health?.services.redis === 'up' ? 'UP' : 'DOWN'}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="flex items-center gap-1.5 text-foreground">
                        <Server className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                        PostgreSQL
                      </span>
                      <span
                        className={cn(
                          'px-1.5 py-0.5 text-[10px] rounded font-mono font-semibold',
                          health?.services.postgres === 'up'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                            : 'bg-rose-500/15 text-rose-700 dark:text-rose-400',
                        )}
                      >
                        {health?.services.postgres === 'up' ? 'UP' : 'DOWN'}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Mobile Slide-Over Menu with Backdrop */}
        {mobileMenuOpen && (
          <div className="md:hidden fixed inset-0 top-14 z-40">
            <div
              className="fixed inset-0 top-14 bg-black/60 backdrop-blur-sm"
              onClick={() => setMobileMenuOpen(false)}
              aria-hidden="true"
            />
            <div className="relative bg-card border-b border-border shadow-2xl p-4 space-y-4 max-h-[calc(100vh-3.5rem)] overflow-y-auto animate-in slide-in-from-top-2 duration-150">
              {/* Mobile Project Switcher */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Active Project ({projects.length})
                  </span>
                  <button
                    type="button"
                    onClick={openCreateModal}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                  >
                    <Plus className="h-3 w-3" />
                    New Project
                  </button>
                </div>
                <Select
                  aria-label="Switch active project"
                  wrapperClassName="w-full"
                  className="h-9 bg-secondary/60 font-medium"
                  value={activeProject?.id || ''}
                  onChange={(e) => {
                    const next = projects.find((p) => p.id === e.target.value);
                    if (next) {
                      setActiveProject(next);
                      setMobileMenuOpen(false);
                    }
                  }}
                >
                  {projects.map((proj) => (
                    <option key={proj.id} value={proj.id}>
                      {proj.name} ({proj.slug})
                    </option>
                  ))}
                </Select>
              </div>

              {/* Mobile Nav Sections */}
              <div className="space-y-4">
                <div>
                  <div className="px-2 mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Observability
                  </div>
                  <nav className="space-y-0.5">
                    {navItems.map((item) => {
                      const active = isRouteActive(item.href);
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          onClick={() => setMobileMenuOpen(false)}
                          className={cn(
                            'flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors',
                            active
                              ? 'bg-primary/15 text-primary border border-primary/20'
                              : 'text-muted-foreground hover:text-foreground hover:bg-accent',
                          )}
                        >
                          <item.icon className="h-4 w-4" />
                          <span>{item.label}</span>
                        </Link>
                      );
                    })}
                  </nav>
                </div>

                <div>
                  <div className="px-2 mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Configuration
                  </div>
                  <nav className="space-y-0.5">
                    {settingsItems.map((item) => {
                      const active = isRouteActive(item.href);
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          onClick={() => setMobileMenuOpen(false)}
                          className={cn(
                            'flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors',
                            active
                              ? 'bg-primary/15 text-primary border border-primary/20'
                              : 'text-muted-foreground hover:text-foreground hover:bg-accent',
                          )}
                        >
                          <item.icon className="h-4 w-4" />
                          <span>{item.label}</span>
                        </Link>
                      );
                    })}
                  </nav>
                </div>
              </div>

              <div className="pt-3 border-t border-border flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-foreground truncate">
                    {user.name || user.email}
                  </div>
                  <div className="text-[11px] text-muted-foreground truncate">{user.email}</div>
                </div>
                <Button size="xs" variant="destructive" onClick={logout}>
                  Log out
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Page Children */}
        <main className="flex-1 min-w-0">{children}</main>
      </div>

      {/* ========================================================= */}
      {/* MODAL: CREATE NEW PROJECT                                 */}
      {/* ========================================================= */}
      <Modal
        isOpen={createModalOpen}
        onClose={() => !isCreatingProject && setCreateModalOpen(false)}
        title="Create New Project"
        subtitle="Projects isolate traces, incidents, alerts, and API ingestion keys."
        maxWidth="md"
      >
        <form onSubmit={handleCreateProjectSubmit} noValidate className="space-y-4">
          {createError && (
            <div
              role="alert"
              className="p-3 text-xs rounded-lg border border-destructive/30 bg-destructive/10 text-destructive"
            >
              {createError}
            </div>
          )}

          <div>
            <label
              htmlFor="new-project-name"
              className="block text-xs font-medium text-foreground mb-1"
            >
              Project Name <span className="text-destructive">*</span>
            </label>
            <input
              id="new-project-name"
              type="text"
              value={newProjectName}
              onChange={(e) => {
                const val = e.target.value;
                setNewProjectName(val);
                if (!slugManuallyEdited) {
                  setNewProjectSlug(slugifyProjectName(val));
                }
                if (createError) setCreateError(null);
              }}
              placeholder="e.g. Acme Backend Services"
              disabled={isCreatingProject}
              className="w-full h-9 px-3 rounded-lg border border-border bg-background text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>

          <div>
            <label
              htmlFor="new-project-slug"
              className="block text-xs font-medium text-foreground mb-1"
            >
              Project Slug <span className="text-muted-foreground">(URL identifier)</span>
            </label>
            <input
              id="new-project-slug"
              type="text"
              value={newProjectSlug}
              onChange={(e) => {
                setSlugManuallyEdited(true);
                setNewProjectSlug(e.target.value.toLowerCase());
                if (createError) setCreateError(null);
              }}
              placeholder="e.g. acme-backend-services"
              disabled={isCreatingProject}
              className="w-full h-9 px-3 rounded-lg border border-border bg-background text-xs font-mono text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>

          <div className="rounded-lg border border-border/60 bg-secondary/40 p-3 text-xs text-muted-foreground space-y-1">
            <div className="font-semibold text-foreground flex items-center gap-1.5">
              <Zap className="h-3.5 w-3.5 text-primary" /> Automatic Provisioning
            </div>
            <div>
              Creating a project automatically generates an initial{' '}
              <code className="font-mono text-foreground">tp_live_...</code> API key ready for
              OpenTelemetry collector ingestion.
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isCreatingProject}
              onClick={() => setCreateModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" isLoading={isCreatingProject}>
              Create Project
            </Button>
          </div>
        </form>
      </Modal>

      {/* Global Command Palette */}
      <CommandPalette
        isOpen={commandOpen}
        onClose={() => setCommandOpen(false)}
        onCreateProject={openCreateModal}
      />
    </div>
  );
}
