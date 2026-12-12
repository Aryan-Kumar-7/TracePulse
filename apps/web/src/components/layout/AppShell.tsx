'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  Database,
  ExternalLink,
  FolderPlus,
  Github,
  Key,
  Layers,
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
import type { HealthResponse, ProjectItem } from '@/lib/types';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { CommandPalette } from './CommandPalette';
import { NotificationBell } from './NotificationBell';

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, projects, activeProject, setActiveProject, logout, createProject, isLoading } =
    useAuth();
  const { theme, toggleTheme, mounted } = useTheme();

  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [newProjectSlug, setNewProjectSlug] = useState('');
  const [isCreatingProject, setIsCreatingProject] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [showHealthMenu, setShowHealthMenu] = useState(false);

  const projectMenuRef = useRef<HTMLDivElement>(null);
  const healthMenuRef = useRef<HTMLDivElement>(null);

  // If on login, register, or auth consent, bypass the shell completely
  const isAuthPage =
    pathname.startsWith('/login') ||
    pathname.startsWith('/register') ||
    pathname.startsWith('/auth');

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

  // Fetch healthcheck status
  const fetchHealth = async () => {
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
    }
  };

  useEffect(() => {
    if (!isAuthPage) {
      fetchHealth();
      const interval = setInterval(fetchHealth, 20000);
      return () => clearInterval(interval);
    }
  }, [isAuthPage]);

  // Click outside listeners
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (projectMenuRef.current && !projectMenuRef.current.contains(e.target as Node)) {
        setProjectMenuOpen(false);
      }
      if (healthMenuRef.current && !healthMenuRef.current.contains(e.target as Node)) {
        setShowHealthMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Close mobile sidebar on route change
  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  if (isAuthPage) {
    return <>{children}</>;
  }

  const handleCreateProjectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjectName.trim()) {
      setCreateError('Project name is required.');
      return;
    }

    try {
      setIsCreatingProject(true);
      setCreateError(null);
      await createProject(newProjectName.trim(), newProjectSlug.trim() || undefined);
      setNewProjectName('');
      setNewProjectSlug('');
      setCreateModalOpen(false);
      setProjectMenuOpen(false);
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
    { label: 'Deployments', href: '/deployments', icon: Rocket },
    { label: 'Trace Explorer', href: '/traces', icon: Layers },
  ];

  const settingsItems = [
    { label: 'Project Settings', href: '/settings/project', icon: Settings },
    { label: 'Ingestion API Keys', href: '/settings/api-keys', icon: Key },
    { label: 'Integrations', href: '/settings/integrations', icon: Github },
    { label: 'Team & Users', href: '/settings/users', icon: Users },
    { label: 'My Profile', href: '/settings/profile', icon: UserIcon },
  ];

  const isHealthy = health?.status === 'healthy';
  const allServicesUp =
    health?.services.redis === 'up' &&
    health?.services.clickhouse === 'up' &&
    health?.services.postgres === 'up';

  const userInitials =
    user?.name
      ?.split(' ')
      .map((n) => n[0])
      .join('')
      .toUpperCase()
      .slice(0, 2) ||
    user?.email?.slice(0, 2).toUpperCase() ||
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
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-tr from-blue-600 via-indigo-600 to-cyan-500 shadow-sm shadow-blue-500/25 border border-white/20 group-hover:scale-105 transition-transform">
              <Activity className="h-4 w-4 text-white" />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-bold tracking-tight text-foreground font-sans">
                TracePulse
              </span>
              <span className="rounded bg-primary/10 px-1 py-0.2 text-[9px] font-semibold text-primary border border-primary/20 font-mono">
                OTel
              </span>
            </div>
          </Link>

          {/* Project Switcher Dropdown Trigger */}
          <div className="relative" ref={projectMenuRef}>
            <button
              onClick={() => setProjectMenuOpen(!projectMenuOpen)}
              className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-border/80 bg-secondary/60 hover:bg-secondary hover:border-slate-300 dark:hover:border-white/20 transition-all text-left"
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
              <ChevronDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
            </button>

            {/* Project Switcher Dropdown Menu */}
            {projectMenuOpen && (
              <div className="absolute top-full left-0 mt-1.5 w-60 rounded-xl border border-border bg-popover p-1.5 shadow-2xl z-50 text-xs animate-in fade-in-50 zoom-in-95 specular-card">
                <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground border-b border-border/60 mb-1">
                  Projects ({projects.length})
                </div>
                <div className="max-h-52 overflow-y-auto space-y-0.5">
                  {projects.map((proj) => {
                    const isSelected = activeProject?.id === proj.id;
                    return (
                      <button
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
                    onClick={() => {
                      setProjectMenuOpen(false);
                      setCreateModalOpen(true);
                    }}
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
                const isSelected =
                  item.href === '/'
                    ? pathname === '/'
                    : pathname === item.href || pathname.startsWith(item.href);

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(
                      'flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors',
                      isSelected
                        ? 'bg-primary/15 text-primary border border-primary/20 shadow-xs'
                        : 'text-muted-foreground hover:text-foreground hover:bg-accent/50',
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
                const isSelected = pathname === item.href || pathname.startsWith(item.href);

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(
                      'flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors',
                      isSelected
                        ? 'bg-primary/15 text-primary border border-primary/20 shadow-xs'
                        : 'text-muted-foreground hover:text-foreground hover:bg-accent/50',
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
              {user?.avatarUrl ? (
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
                  {user?.name || user?.email?.split('@')[0] || 'User'}
                </div>
                <div className="text-[10px] text-muted-foreground truncate leading-tight">
                  {user?.email || ''}
                </div>
              </div>
            </Link>

            <div className="flex items-center gap-1 shrink-0">
              <Link
                href="/settings/users"
                className="rounded bg-secondary px-1.5 py-0.5 text-[9px] font-mono font-semibold text-muted-foreground border border-border/60 hover:text-foreground hover:bg-accent transition-colors"
                title="Manage team roles"
              >
                {user?.role || 'ADMIN'}
              </Link>
              <button
                onClick={logout}
                className="h-7 w-7 flex items-center justify-center rounded-lg text-muted-foreground hover:text-rose-500 hover:bg-rose-500/10 transition-colors"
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
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-border/80 bg-background/80 px-4 sm:px-6 backdrop-blur-md">
          {/* Mobile hamburger & Breadcrumb */}
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="md:hidden flex items-center justify-center h-8 w-8 rounded-lg border border-border bg-secondary/60 text-muted-foreground hover:text-foreground"
              aria-label="Toggle navigation menu"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>

            <div className="flex items-center gap-2 text-xs">
              <span className="text-muted-foreground font-mono hidden sm:inline">
                {activeProject?.name || 'TracePulse'}
              </span>
              <span className="text-border hidden sm:inline">/</span>
              <span className="font-semibold text-foreground capitalize">
                {pathname === '/'
                  ? 'System Overview'
                  : pathname.replace(/^\//, '').replace(/\//g, ' / ')}
              </span>
            </div>
          </div>

          {/* Right Controls: Command Palette, Theme, Health */}
          <div className="flex items-center gap-2 sm:gap-3">
            {/* Command Palette Trigger */}
            <button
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
                <Moon className="h-3.5 w-3.5 text-slate-700" />
              )}
            </Button>

            {/* Infrastructure Health Popover */}
            <div className="relative" ref={healthMenuRef}>
              <button
                onClick={() => setShowHealthMenu(!showHealthMenu)}
                className={cn(
                  'flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-all shadow-xs',
                  isHealthy && allServicesUp
                    ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                    : 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400',
                )}
                title="Infrastructure Health Status"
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
                  {isHealthy && allServicesUp ? 'Operational' : 'Degraded'}
                </span>
              </button>

              {showHealthMenu && (
                <div className="absolute right-0 mt-2 w-72 rounded-xl border border-border bg-popover/95 p-3.5 shadow-xl backdrop-blur-md z-50 text-xs specular-card">
                  <div className="flex items-center justify-between pb-2 border-b border-border/60">
                    <span className="font-semibold text-foreground">Infrastructure</span>
                    <span className="text-[10px] font-mono text-muted-foreground bg-secondary px-1.5 py-0.5 rounded">
                      :4000
                    </span>
                  </div>
                  <div className="mt-2.5 space-y-2 text-xs">
                    <div className="flex justify-between items-center">
                      <span className="flex items-center gap-1.5 text-foreground">
                        <Database className="h-3.5 w-3.5 text-purple-400" /> ClickHouse
                      </span>
                      <span
                        className={cn(
                          'px-1.5 py-0.5 text-[10px] rounded font-mono',
                          health?.services.clickhouse === 'up'
                            ? 'bg-emerald-500/15 text-emerald-500'
                            : 'bg-rose-500/15 text-rose-500',
                        )}
                      >
                        {health?.services.clickhouse === 'up' ? 'UP' : 'DOWN'}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="flex items-center gap-1.5 text-foreground">
                        <Radio className="h-3.5 w-3.5 text-amber-400" /> Redis Streams
                      </span>
                      <span
                        className={cn(
                          'px-1.5 py-0.5 text-[10px] rounded font-mono',
                          health?.services.redis === 'up'
                            ? 'bg-emerald-500/15 text-emerald-500'
                            : 'bg-rose-500/15 text-rose-500',
                        )}
                      >
                        {health?.services.redis === 'up' ? 'UP' : 'DOWN'}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="flex items-center gap-1.5 text-foreground">
                        <Server className="h-3.5 w-3.5 text-blue-400" /> PostgreSQL
                      </span>
                      <span
                        className={cn(
                          'px-1.5 py-0.5 text-[10px] rounded font-mono',
                          health?.services.postgres === 'up'
                            ? 'bg-emerald-500/15 text-emerald-500'
                            : 'bg-rose-500/15 text-rose-500',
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

        {/* Mobile Slide-Over Menu */}
        {mobileMenuOpen && (
          <div className="md:hidden border-b border-border bg-card p-4 space-y-4 animate-in slide-in-from-top-2">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-1">
                Active Project
              </div>
              <div className="text-sm font-semibold">{activeProject?.name}</div>
            </div>
            <nav className="space-y-1">
              {[...navItems, ...settingsItems].map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-accent"
                >
                  <item.icon className="h-4 w-4" />
                  <span>{item.label}</span>
                </Link>
              ))}
            </nav>
            <div className="pt-3 border-t border-border flex items-center justify-between">
              <span className="text-xs text-muted-foreground">{user?.email}</span>
              <Button size="xs" variant="destructive" onClick={logout}>
                Log out
              </Button>
            </div>
          </div>
        )}

        {/* Page Children */}
        <main className="flex-1">{children}</main>
      </div>

      {/* ========================================================= */}
      {/* MODAL: CREATE NEW PROJECT                                 */}
      {/* ========================================================= */}
      <Modal
        isOpen={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        title="Create New Project"
        subtitle="Projects isolate traces, incidents, alerts, and API ingestion keys."
        maxWidth="md"
      >
        <form onSubmit={handleCreateProjectSubmit} className="space-y-4">
          {createError && (
            <div className="p-3 text-xs rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-500">
              {createError}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-foreground mb-1">
              Project Name <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              value={newProjectName}
              onChange={(e) => {
                setNewProjectName(e.target.value);
                if (!newProjectSlug || newProjectSlug === newProjectName.toLowerCase().replace(/[^a-z0-9]+/g, '-')) {
                  setNewProjectSlug(e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '-'));
                }
              }}
              placeholder="e.g. Acme Backend Services"
              required
              className="w-full h-9 px-3 rounded-lg border border-border bg-background text-xs focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-foreground mb-1">
              Project Slug <span className="text-muted-foreground">(URL identifier)</span>
            </label>
            <input
              type="text"
              value={newProjectSlug}
              onChange={(e) => setNewProjectSlug(e.target.value)}
              placeholder="e.g. acme-backend-services"
              className="w-full h-9 px-3 rounded-lg border border-border bg-background text-xs font-mono focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>

          <div className="rounded-lg border border-border/60 bg-secondary/40 p-3 text-xs text-muted-foreground space-y-1">
            <div className="font-semibold text-foreground flex items-center gap-1.5">
              <Zap className="h-3.5 w-3.5 text-primary" /> Automatic Provisioning
            </div>
            <div>
              Creating a project automatically generates an initial <code>tp_live_...</code> API
              key ready for OpenTelemetry collector ingestion.
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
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
      />
    </div>
  );
}
