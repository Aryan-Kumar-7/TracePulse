'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Cloud,
  GitBranch,
  GitCommit,
  RefreshCw,
  Rocket,
  Server,
  Settings,
  Sparkles,
  User as UserIcon,
  XCircle,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import type {
  DeployConnectionView,
  DeploymentItem,
  DeployProvider,
  DeployStatus,
} from '@/lib/types';
import { cn, timeAgo } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/card';

const STATUS_BADGE_MAP: Record<
  DeployStatus,
  { label: string; className: string; icon: React.ComponentType<{ className?: string }> }
> = {
  READY: {
    label: 'READY',
    className: 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30',
    icon: CheckCircle2,
  },
  BUILDING: {
    label: 'BUILDING',
    className: 'bg-amber-500/15 text-amber-500 border-amber-500/30',
    icon: Clock,
  },
  FAILED: {
    label: 'FAILED',
    className: 'bg-rose-500/15 text-rose-500 border-rose-500/30',
    icon: XCircle,
  },
  CANCELED: {
    label: 'CANCELED',
    className: 'bg-secondary text-muted-foreground border-border',
    icon: AlertCircle,
  },
};

export default function DeploymentsPage() {
  const { activeProject, isLoading: authLoading } = useAuth();

  const [deployments, setDeployments] = useState<DeploymentItem[]>([]);
  const [connections, setConnections] = useState<DeployConnectionView[]>([]);
  const [environmentFilter, setEnvironmentFilter] = useState<string>('all');
  const [providerFilter, setProviderFilter] = useState<'ALL' | DeployProvider>('ALL');
  const [isLoading, setIsLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const loadData = useCallback(async () => {
    if (!activeProject?.id) {
      setDeployments([]);
      setConnections([]);
      setIsLoading(false);
      return;
    }

    try {
      setIsLoading(true);
      const [deploysRes, connsRes] = await Promise.all([
        api.getDeployments({
          projectId: activeProject.id,
          environment: environmentFilter === 'all' ? undefined : environmentFilter,
          provider: providerFilter === 'ALL' ? undefined : providerFilter,
          limit: 50,
        }),
        api.getDeployConnections(activeProject.id),
      ]);
      setDeployments(deploysRes.deployments || []);
      setConnections(connsRes.connections || []);
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to load deployments.',
      });
    } finally {
      setIsLoading(false);
    }
  }, [activeProject?.id, environmentFilter, providerFilter]);

  useEffect(() => {
    if (authLoading) return;
    loadData();
  }, [authLoading, loadData]);

  const handleSyncConnection = async (conn: DeployConnectionView) => {
    try {
      setBusyAction(`sync-${conn.id}`);
      setFeedback(null);
      const res = await api.syncDeployConnection(conn.id);
      setFeedback({
        type: 'success',
        text: `Synced ${res.syncedCount} deployment${res.syncedCount === 1 ? '' : 's'} from ${conn.provider} (${conn.displayName}).`,
      });
      await loadData();
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Sync failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSimulateDeploy = async (conn: DeployConnectionView) => {
    try {
      setBusyAction(`test-${conn.id}`);
      setFeedback(null);
      const res = await api.testDeployConnection(conn.id);
      setFeedback({
        type: 'success',
        text: `Simulated ${res.deployment.provider} deploy ${res.deployment.externalDeployId} for ${res.deployment.serviceName}.`,
      });
      await loadData();
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to simulate deploy.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const productionCount = deployments.filter((d) => d.environment === 'production').length;
  const readyCount = deployments.filter((d) => d.status === 'READY').length;
  const failedCount = deployments.filter((d) => d.status === 'FAILED').length;
  const latestDeploy = deployments[0] || null;

  return (
    <div className="bg-background text-foreground flex flex-col font-sans">
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-border/80">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-400">
                <Rocket className="h-5 w-5" />
              </div>
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-foreground">
                Cloud Deployments Timeline
              </h1>
              {activeProject && (
                <span className="rounded-full bg-secondary border border-border px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                  Project: <strong className="text-foreground">{activeProject.name}</strong>
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-1 max-w-2xl">
              Track Render backend and Vercel frontend releases for this project. TracePulse correlates recent deploys within 60 minutes of anomalies to pinpoint regressions.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/settings/integrations"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-border bg-secondary/60 hover:bg-secondary text-foreground transition-colors"
            >
              <Settings className="h-3.5 w-3.5" />
              <span>Manage Connections</span>
            </Link>
            <Button
              variant="outline"
              size="sm"
              isLoading={isLoading}
              onClick={loadData}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            >
              Refresh
            </Button>
          </div>
        </div>

        {/* Feedback */}
        {feedback && (
          <div
            className={cn(
              'p-3.5 rounded-xl border flex items-center justify-between gap-3 text-xs',
              feedback.type === 'success'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-500'
                : 'bg-destructive/10 border-destructive/30 text-destructive',
            )}
          >
            <span>{feedback.text}</span>
            <button onClick={() => setFeedback(null)} className="opacity-70 hover:opacity-100">
              ✕
            </button>
          </div>
        )}

        {/* Summary Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <Card className="p-4 border-border bg-card/60">
            <div className="text-[11px] uppercase font-semibold text-muted-foreground">
              Tracked Deploys
            </div>
            <div className="text-2xl font-extrabold text-foreground mt-1 tabular-nums">
              {deployments.length}
            </div>
            <div className="text-[11px] text-muted-foreground mt-0.5">
              {connections.length} provider connection{connections.length === 1 ? '' : 's'}
            </div>
          </Card>

          <Card className="p-4 border-border bg-card/60">
            <div className="text-[11px] uppercase font-semibold text-muted-foreground">
              Production Releases
            </div>
            <div className="text-2xl font-extrabold text-primary mt-1 tabular-nums">
              {productionCount}
            </div>
            <div className="text-[11px] text-muted-foreground mt-0.5">
              Prioritized in incident RCA
            </div>
          </Card>

          <Card className="p-4 border-border bg-card/60">
            <div className="text-[11px] uppercase font-semibold text-muted-foreground">
              Healthy / Failed
            </div>
            <div className="text-2xl font-extrabold mt-1 tabular-nums flex items-center gap-2">
              <span className="text-emerald-500">{readyCount}</span>
              <span className="text-muted-foreground text-base">/</span>
              <span className={failedCount > 0 ? 'text-rose-500' : 'text-muted-foreground'}>
                {failedCount}
              </span>
            </div>
            <div className="text-[11px] text-muted-foreground mt-0.5">
              READY vs FAILED builds
            </div>
          </Card>

          <Card className="p-4 border-border bg-card/60">
            <div className="text-[11px] uppercase font-semibold text-muted-foreground">
              Latest Release
            </div>
            <div className="text-base font-bold text-foreground mt-1 truncate">
              {latestDeploy ? latestDeploy.serviceName : 'No deploys yet'}
            </div>
            <div className="text-[11px] text-muted-foreground mt-0.5">
              {latestDeploy
                ? `${latestDeploy.provider} • ${timeAgo(latestDeploy.deployedAt)}`
                : 'Connect Render or Vercel'}
            </div>
          </Card>
        </div>

        {/* Connected Providers Quick Actions */}
        {connections.length > 0 && (
          <Card className="p-4 border-border bg-card/50 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs font-semibold text-muted-foreground flex items-center gap-2">
              <Cloud className="h-4 w-4 text-primary" />
              <span>Connected Project Providers:</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {connections.map((conn) => (
                <div
                  key={conn.id}
                  className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-border bg-background/70 text-xs"
                >
                  <span className="font-mono text-[10px] font-bold text-primary">
                    {conn.provider}
                  </span>
                  <span className="font-medium text-foreground">{conn.displayName}</span>
                  {conn.hasApiToken && conn.provider !== 'CUSTOM' && (
                    <Button
                      size="xs"
                      variant="outline"
                      isLoading={busyAction === `sync-${conn.id}`}
                      onClick={() => handleSyncConnection(conn)}
                      leftIcon={<RefreshCw className="h-3 w-3" />}
                    >
                      Sync
                    </Button>
                  )}
                  <Button
                    size="xs"
                    variant="outline"
                    isLoading={busyAction === `test-${conn.id}`}
                    onClick={() => handleSimulateDeploy(conn)}
                    leftIcon={<Sparkles className="h-3 w-3 text-amber-400" />}
                  >
                    Simulate
                  </Button>
                </div>
              ))}
            </div>
          </Card>
        )}

        {/* Filters */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 rounded-lg bg-secondary/70 p-1 border border-border text-xs">
            {(['all', 'production', 'preview', 'staging'] as const).map((env) => (
              <button
                key={env}
                onClick={() => setEnvironmentFilter(env)}
                className={cn(
                  'px-2.5 py-1 rounded-md font-medium capitalize transition-colors',
                  environmentFilter === env
                    ? 'bg-card text-foreground shadow-xs border border-border'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {env === 'all' ? 'All Environments' : env}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 rounded-lg bg-secondary/70 p-1 border border-border text-xs font-mono">
            {(['ALL', 'RENDER', 'VERCEL', 'CUSTOM'] as const).map((prov) => (
              <button
                key={prov}
                onClick={() => setProviderFilter(prov)}
                className={cn(
                  'px-2.5 py-1 rounded-md font-medium transition-colors',
                  providerFilter === prov
                    ? 'bg-card text-foreground shadow-xs border border-border'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {prov}
              </button>
            ))}
          </div>
        </div>

        {/* Timeline List */}
        {isLoading ? (
          <div className="space-y-3">
            {[1, 2, 3, 4].map((row) => (
              <div
                key={row}
                className="h-24 rounded-xl bg-secondary/40 border border-border/60 animate-pulse"
              />
            ))}
          </div>
        ) : deployments.length === 0 ? (
          <Card className="p-10 border-dashed border-border bg-card/40 text-center space-y-3">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-500/10 text-indigo-400">
              <Rocket className="h-6 w-6" />
            </div>
            <h3 className="text-base font-bold text-foreground">
              No Deployments Recorded for This Project
            </h3>
            <p className="text-xs text-muted-foreground max-w-md mx-auto">
              Configure a per-project Render or Vercel webhook (or encrypted API token) in Integrations, or trigger a 1-click simulated deploy to verify regression correlation.
            </p>
            <div className="pt-2">
              <Link
                href="/settings/integrations"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-primary text-primary-foreground hover:opacity-90 transition-opacity"
              >
                <Settings className="h-3.5 w-3.5" />
                <span>Configure Cloud Deployments</span>
              </Link>
            </div>
          </Card>
        ) : (
          <div className="space-y-3">
            {deployments.map((dep) => {
              const statusMeta = STATUS_BADGE_MAP[dep.status] || STATUS_BADGE_MAP.BUILDING;
              const StatusIcon = statusMeta.icon;

              return (
                <Card
                  key={dep.id}
                  className="p-4 sm:p-5 border-border bg-card/70 hover:border-primary/30 transition-colors"
                >
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-2 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-mono font-bold border',
                            dep.provider === 'RENDER'
                              ? 'bg-indigo-500/15 text-indigo-400 border-indigo-500/30'
                              : dep.provider === 'VERCEL'
                                ? 'bg-zinc-900 text-white border-white/15 dark:bg-white dark:text-zinc-900'
                                : 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30',
                          )}
                        >
                          {dep.provider === 'VERCEL' ? '▲ VERCEL' : dep.provider === 'RENDER' ? (
                            <>
                              <Server className="h-3 w-3" /> RENDER
                            </>
                          ) : (
                            'CUSTOM'
                          )}
                        </span>

                        <span
                          className={cn(
                            'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-semibold border',
                            statusMeta.className,
                          )}
                        >
                          <StatusIcon
                            className={cn(
                              'h-3 w-3',
                              dep.status === 'BUILDING' && 'animate-pulse',
                            )}
                          />
                          {statusMeta.label}
                        </span>

                        <span
                          className={cn(
                            'rounded-full px-2 py-0.5 text-[10px] font-mono font-medium border capitalize',
                            dep.environment === 'production'
                              ? 'bg-blue-500/10 text-blue-400 border-blue-500/25'
                              : 'bg-secondary text-muted-foreground border-border',
                          )}
                        >
                          {dep.environment}
                        </span>

                        <span className="text-sm font-bold text-foreground">
                          {dep.serviceName}
                        </span>

                        <span className="text-[11px] font-mono text-muted-foreground">
                          {dep.externalDeployId}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                        {dep.branch && (
                          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-foreground/80">
                            <GitBranch className="h-3 w-3 text-primary" />
                            {dep.branch}
                          </span>
                        )}

                        {dep.commitSha && (
                          <span className="inline-flex items-center gap-1 rounded bg-secondary px-1.5 py-0.5 font-mono text-[11px] text-foreground border border-border">
                            <GitCommit className="h-3 w-3 text-purple-400" />
                            {dep.commitSha.slice(0, 7)}
                          </span>
                        )}

                        {dep.commitMessage && (
                          <span className="truncate max-w-lg text-foreground/90">
                            &quot;{dep.commitMessage}&quot;
                          </span>
                        )}

                        {dep.commitAuthor && (
                          <span className="inline-flex items-center gap-1 text-[11px]">
                            <UserIcon className="h-3 w-3" />
                            {dep.commitAuthor}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right">
                        <div className="text-xs font-medium text-foreground">
                          {timeAgo(dep.deployedAt)}
                        </div>
                        <div className="text-[10px] font-mono text-muted-foreground">
                          {new Date(dep.deployedAt).toLocaleString()}
                        </div>
                      </div>

                      {dep.deployUrl && (
                        <a
                          href={dep.deployUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border bg-secondary/60 hover:bg-secondary text-xs font-semibold text-primary transition-colors"
                        >
                          <span>Open</span>
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
