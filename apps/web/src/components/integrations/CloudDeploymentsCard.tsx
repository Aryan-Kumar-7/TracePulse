'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Key,
  Lock,
  Plus,
  RefreshCw,
  Rocket,
  RotateCw,
  Server,
  ShieldCheck,
  Sparkles,
  Trash2,
  Webhook,
  Zap,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import type {
  DeployConnectionView,
  DeployIntegrationsStatus,
  DeployProvider,
  DiscoveredRenderService,
  DiscoveredVercelProject,
} from '@/lib/types';
import { cn, timeAgo } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/card';

export interface CloudDeploymentsCardProps {
  projectId?: string;
  projectName?: string;
}

export function CloudDeploymentsCard({
  projectId,
  projectName,
}: CloudDeploymentsCardProps) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { projects, setActiveProject } = useAuth();

  const [status, setStatus] = useState<DeployIntegrationsStatus | null>(null);
  const [connections, setConnections] = useState<DeployConnectionView[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Vercel 1-Click OAuth / Project Picker state
  const [vercelProjects, setVercelProjects] = useState<DiscoveredVercelProject[]>([]);
  const [selectedVercelProjectId, setSelectedVercelProjectId] = useState('');
  const [isLoadingVercelProjects, setIsLoadingVercelProjects] = useState(false);
  const [isConnectingVercelOAuth, setIsConnectingVercelOAuth] = useState(false);
  const [vercelTokenInput, setVercelTokenInput] = useState('');

  // Render Account / Service Picker state
  const [renderServices, setRenderServices] = useState<DiscoveredRenderService[]>([]);
  const [selectedRenderServiceId, setSelectedRenderServiceId] = useState('');
  const [isLoadingRenderServices, setIsLoadingRenderServices] = useState(false);
  const [renderApiKeyInput, setRenderApiKeyInput] = useState('');

  // Advanced webhook/custom CI/CD drawer
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customProvider, setCustomProvider] = useState<DeployProvider>('CUSTOM');

  // Per-connection state
  const [revealedSecrets, setRevealedSecrets] = useState<Record<string, string>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const vercelCallbackStatus = searchParams.get('vercel');
  const vercelCallbackAccount = searchParams.get('account');
  const vercelCallbackProjectId = searchParams.get('projectId');
  const vercelCallbackError = searchParams.get('vercel_error');

  const loadVercelProjects = useCallback(async (targetProjectId: string) => {
    try {
      setIsLoadingVercelProjects(true);
      const res = await api.listVercelProjects(targetProjectId);
      setVercelProjects(res.projects || []);
    } catch (err: any) {
      setVercelProjects([]);
      setFeedback({
        type: 'error',
        text: err?.message || 'Unable to load projects from connected Vercel account.',
      });
    } finally {
      setIsLoadingVercelProjects(false);
    }
  }, []);

  const loadRenderServices = useCallback(async (targetProjectId: string) => {
    try {
      setIsLoadingRenderServices(true);
      const res = await api.listRenderServices(targetProjectId);
      setRenderServices(res.services || []);
    } catch (err: any) {
      setRenderServices([]);
      setFeedback({
        type: 'error',
        text: err?.message || 'Unable to load services from connected Render account.',
      });
    } finally {
      setIsLoadingRenderServices(false);
    }
  }, []);

  const loadStatus = useCallback(
    async (targetId?: string) => {
      const id = targetId || projectId;
      if (!id) {
        setStatus(null);
        setConnections([]);
        setVercelProjects([]);
        setRenderServices([]);
        setIsLoading(false);
        return;
      }

      try {
        setIsLoading(true);
        const res = await api.getDeployIntegrationsStatus(id);
        setStatus(res);
        setConnections(res.connections || []);

        if (res.project?.vercelInstallation && res.project.id) {
          await loadVercelProjects(res.project.id);
        } else {
          setVercelProjects([]);
          setSelectedVercelProjectId('');
        }

        if (res.project?.renderInstallation && res.project.id) {
          await loadRenderServices(res.project.id);
        } else {
          setRenderServices([]);
          setSelectedRenderServiceId('');
        }
      } catch (err: any) {
        setFeedback({
          type: 'error',
          text: err?.message || 'Failed to load cloud deployment integrations.',
        });
      } finally {
        setIsLoading(false);
      }
    },
    [projectId, loadVercelProjects, loadRenderServices],
  );

  // Handle Vercel OAuth callback redirect params
  useEffect(() => {
    if (vercelCallbackStatus === 'connected') {
      if (vercelCallbackProjectId && vercelCallbackProjectId !== projectId) {
        const matched = projects.find((p) => p.id === vercelCallbackProjectId);
        if (matched) setActiveProject(matched);
      }
      setFeedback({
        type: 'success',
        text: vercelCallbackAccount
          ? `Connected Vercel account "${vercelCallbackAccount}"! Pick a Vercel project from the dropdown below.`
          : 'Vercel connected! Pick a Vercel project from the dropdown below.',
      });
      router.replace('/settings/integrations');
      loadStatus(vercelCallbackProjectId || projectId);
      return;
    }

    if (vercelCallbackError) {
      setFeedback({
        type: 'error',
        text: `Vercel connection failed: ${vercelCallbackError}`,
      });
      router.replace('/settings/integrations');
    }
  }, [
    vercelCallbackStatus,
    vercelCallbackAccount,
    vercelCallbackProjectId,
    vercelCallbackError,
    projectId,
    projects,
    setActiveProject,
    router,
    loadStatus,
  ]);

  useEffect(() => {
    setRevealedSecrets({});
    setVercelTokenInput('');
    setRenderApiKeyInput('');
    loadStatus(projectId);
  }, [projectId, loadStatus]);

  const handleConnectVercelOAuth = async () => {
    const targetProjectId = projectId || status?.project?.id;
    if (!targetProjectId) return;

    try {
      setIsConnectingVercelOAuth(true);
      setFeedback(null);
      const res = await api.getVercelOAuthUrl(targetProjectId);
      window.location.href = res.url;
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to initiate Vercel OAuth.',
      });
      setIsConnectingVercelOAuth(false);
    }
  };

  const handleConnectVercelToken = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetProjectId = projectId || status?.project?.id;
    if (!targetProjectId || !vercelTokenInput.trim()) return;

    try {
      setBusyId('connect-vercel-token');
      setFeedback(null);
      await api.connectVercelWithToken(targetProjectId, vercelTokenInput.trim());
      setVercelTokenInput('');
      setFeedback({
        type: 'success',
        text: 'Vercel account connected! Select your Vercel project from the dropdown below.',
      });
      await loadStatus(targetProjectId);
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to connect Vercel account.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleLinkVercelProject = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetProjectId = projectId || status?.project?.id;
    if (!targetProjectId || !selectedVercelProjectId) return;

    const chosen = vercelProjects.find((p) => p.id === selectedVercelProjectId);
    if (!chosen) return;

    try {
      setBusyId('link-vercel');
      setFeedback(null);
      const res = await api.linkVercelProject(
        targetProjectId,
        chosen.id,
        chosen.name,
      );
      setSelectedVercelProjectId('');
      setFeedback({
        type: 'success',
        text: `Linked Vercel project "${chosen.name}" and synced ${res.syncedCount} deployment${res.syncedCount === 1 ? '' : 's'}. Automatic 60s sync is active.`,
      });
      await loadStatus(targetProjectId);
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to link Vercel project.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleDisconnectVercel = async () => {
    const targetProjectId = projectId || status?.project?.id;
    if (!targetProjectId) return;
    if (!confirm('Disconnect this Vercel account from the project?')) return;

    try {
      setBusyId('disconnect-vercel');
      setFeedback(null);
      await api.disconnectVercel(targetProjectId);
      setFeedback({ type: 'success', text: 'Vercel account disconnected.' });
      await loadStatus(targetProjectId);
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to disconnect Vercel.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleConnectRender = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetProjectId = projectId || status?.project?.id;
    if (!targetProjectId || !renderApiKeyInput.trim()) return;

    try {
      setBusyId('connect-render');
      setFeedback(null);
      await api.connectRenderAccount(targetProjectId, renderApiKeyInput.trim());
      setRenderApiKeyInput('');
      setFeedback({
        type: 'success',
        text: 'Render workspace connected! Select your Render service from the dropdown below.',
      });
      await loadStatus(targetProjectId);
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to connect Render workspace.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleLinkRenderService = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetProjectId = projectId || status?.project?.id;
    if (!targetProjectId || !selectedRenderServiceId) return;

    const chosen = renderServices.find((s) => s.id === selectedRenderServiceId);
    if (!chosen) return;

    try {
      setBusyId('link-render');
      setFeedback(null);
      const res = await api.linkRenderService(
        targetProjectId,
        chosen.id,
        chosen.name,
      );
      setSelectedRenderServiceId('');
      setFeedback({
        type: 'success',
        text: `Linked Render service "${chosen.name}" and synced ${res.syncedCount} deployment${res.syncedCount === 1 ? '' : 's'}. Automatic 60s sync is active.`,
      });
      await loadStatus(targetProjectId);
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to link Render service.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleDisconnectRender = async () => {
    const targetProjectId = projectId || status?.project?.id;
    if (!targetProjectId) return;
    if (!confirm('Disconnect this Render workspace from the project?')) return;

    try {
      setBusyId('disconnect-render');
      setFeedback(null);
      await api.disconnectRender(targetProjectId);
      setFeedback({ type: 'success', text: 'Render workspace disconnected.' });
      await loadStatus(targetProjectId);
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to disconnect Render.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateWebhookConnection = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetProjectId = projectId || status?.project?.id;
    if (!targetProjectId || !customName.trim()) return;

    try {
      setBusyId('create-advanced');
      setFeedback(null);
      const res = await api.createDeployConnection({
        projectId: targetProjectId,
        provider: customProvider,
        displayName: customName.trim(),
      });
      setRevealedSecrets((prev) => ({
        ...prev,
        [res.connection.id]: res.webhookSecret,
      }));
      setCustomName('');
      setFeedback({
        type: 'success',
        text: `Created ${res.connection.provider} webhook endpoint for "${res.connection.displayName}".`,
      });
      await loadStatus(targetProjectId);
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to create webhook connection.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleSync = async (conn: DeployConnectionView) => {
    try {
      setBusyId(`sync-${conn.id}`);
      setFeedback(null);
      const res = await api.syncDeployConnection(conn.id);
      setFeedback({
        type: 'success',
        text: `Synced ${res.syncedCount} deployment${res.syncedCount === 1 ? '' : 's'} from ${conn.provider} (${conn.displayName}).`,
      });
      await loadStatus(projectId);
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || `Failed to sync ${conn.provider}.`,
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleSimulateTest = async (conn: DeployConnectionView) => {
    try {
      setBusyId(`test-${conn.id}`);
      setFeedback(null);
      const res = await api.testDeployConnection(conn.id);
      setFeedback({
        type: 'success',
        text: `Simulated ${res.deployment.provider} deploy (${res.deployment.externalDeployId}) for "${res.deployment.serviceName}".`,
      });
      await loadStatus(projectId);
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to simulate test deployment.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (conn: DeployConnectionView) => {
    if (!confirm(`Remove "${conn.displayName}" (${conn.provider}) from this project?`)) {
      return;
    }

    try {
      setBusyId(`delete-${conn.id}`);
      setFeedback(null);
      await api.deleteDeployConnection(conn.id);
      setFeedback({
        type: 'success',
        text: `Removed "${conn.displayName}".`,
      });
      await loadStatus(projectId);
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to remove connection.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleSecret = async (connId: string) => {
    if (revealedSecrets[connId]) {
      setRevealedSecrets((prev) => {
        const next = { ...prev };
        delete next[connId];
        return next;
      });
      return;
    }

    try {
      setBusyId(`secret-${connId}`);
      const res = await api.revealDeploySecret(connId);
      setRevealedSecrets((prev) => ({
        ...prev,
        [connId]: res.webhookSecret,
      }));
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to reveal signing secret.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRotateSecret = async (conn: DeployConnectionView) => {
    if (!confirm(`Rotate webhook signing secret for "${conn.displayName}"?`)) return;

    try {
      setBusyId(`rotate-${conn.id}`);
      const res = await api.rotateDeploySecret(conn.id);
      setRevealedSecrets((prev) => ({
        ...prev,
        [conn.id]: res.webhookSecret,
      }));
      setFeedback({
        type: 'success',
        text: `Rotated signing secret for "${conn.displayName}".`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to rotate secret.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleCopy = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      setFeedback({ type: 'error', text: 'Clipboard write failed.' });
    }
  };

  const vercelInstall = status?.project?.vercelInstallation;
  const renderInstall = status?.project?.renderInstallation;
  const currentProjectId = projectId || status?.project?.id;
  const currentProjectName = status?.project?.name || projectName || 'this project';

  return (
    <Card className="p-6 sm:p-8 border-border bg-card/60 backdrop-blur-sm space-y-6">
      {/* Header matching GitHub & Slack Integration Cards */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-border/80">
        <div className="flex items-center gap-3.5">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-tr from-indigo-600 to-cyan-500 text-white border border-white/10 shadow-md">
            <Rocket className="h-6 w-6" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-lg font-bold text-foreground tracking-tight">
                Cloud Deployments (Vercel &amp; Render)
              </h3>
              <span className="rounded-full bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 px-2 py-0.5 text-[10px] font-semibold uppercase font-mono">
                1-Click Discovery
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Connect your Vercel or Render account once and pick the project/service from a dropdown for{' '}
              <span className="font-semibold text-foreground">{currentProjectName}</span>.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {connections.length > 0 && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
              <span>{connections.length} Linked</span>
            </span>
          )}
          <Link
            href="/deployments"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-border bg-secondary/60 hover:bg-secondary text-foreground transition-colors"
          >
            <span>Timeline</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={cn(
            'p-3.5 rounded-xl border flex items-center justify-between gap-3 text-xs',
            feedback.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
              : 'bg-destructive/10 border-destructive/30 text-destructive',
          )}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="opacity-70 hover:opacity-100"
          >
            ✕
          </button>
        </div>
      )}

      {isLoading ? (
        <div className="h-36 rounded-xl bg-secondary/40 border border-border/60 animate-pulse" />
      ) : (
        <div className="space-y-6">
          {/* ============================================================== */}
          {/* 1. VERCEL 1-CLICK OAUTH + PROJECT DROPDOWN                     */}
          {/* ============================================================== */}
          <div className="p-5 rounded-xl border border-border bg-background/50 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border/70">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-zinc-900 text-white dark:bg-white dark:text-zinc-900 font-bold text-sm shadow-sm">
                  ▲
                </div>
                <div>
                  <div className="text-sm font-bold text-foreground flex items-center gap-2">
                    <span>Vercel Frontend &amp; Edge</span>
                    <span className="rounded-full bg-blue-500/10 text-blue-400 border border-blue-500/20 px-2 py-0.5 text-[10px] font-mono font-semibold uppercase">
                      OAuth App
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Authorize Vercel once and select your frontend project from a dropdown.
                  </p>
                </div>
              </div>

              {vercelInstall ? (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">
                  <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                  <span>Connected: {vercelInstall.accountName}</span>
                </div>
              ) : (
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-secondary border border-border text-muted-foreground">
                  Not Connected
                </span>
              )}
            </div>

            {vercelInstall ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-secondary/40 border border-border">
                  <div className="text-xs">
                    <div className="font-bold text-foreground">
                      {vercelInstall.accountName}
                    </div>
                    <div className="text-muted-foreground font-mono text-[11px]">
                      Config ID: {vercelInstall.configurationId}
                      {vercelInstall.teamId ? ` • Team: ${vercelInstall.teamId}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      size="xs"
                      variant="outline"
                      isLoading={isLoadingVercelProjects}
                      onClick={() =>
                        currentProjectId && loadVercelProjects(currentProjectId)
                      }
                      leftIcon={<RefreshCw className="h-3 w-3" />}
                    >
                      Refresh Projects
                    </Button>
                    <Button
                      size="xs"
                      variant="outline"
                      isLoading={busyId === 'disconnect-vercel'}
                      onClick={handleDisconnectVercel}
                      className="text-destructive hover:bg-destructive/10 hover:border-destructive/30"
                      leftIcon={<Trash2 className="h-3 w-3" />}
                    >
                      Disconnect
                    </Button>
                  </div>
                </div>

                <form
                  onSubmit={handleLinkVercelProject}
                  className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3"
                >
                  <select
                    value={selectedVercelProjectId}
                    onChange={(e) => setSelectedVercelProjectId(e.target.value)}
                    className="flex-1 h-10 px-3.5 rounded-lg border border-border bg-card text-foreground text-xs sm:text-sm font-mono focus:outline-hidden focus:ring-2 focus:ring-primary"
                  >
                    <option value="">
                      -- Choose a Vercel project ({vercelProjects.length} available) --
                    </option>
                    {vercelProjects.map((vp) => (
                      <option key={vp.id} value={vp.id}>
                        {vp.name}
                        {vp.framework ? ` (${vp.framework})` : ''}
                      </option>
                    ))}
                  </select>

                  <Button
                    type="submit"
                    variant="primary"
                    size="md"
                    isLoading={busyId === 'link-vercel'}
                    disabled={!selectedVercelProjectId}
                    leftIcon={<Plus className="h-4 w-4" />}
                  >
                    Link &amp; Sync Project
                  </Button>
                </form>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="p-3.5 rounded-xl bg-secondary/30 border border-border/80 space-y-1">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-primary">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      <span>Zero Manual IDs</span>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      No copying <code className="font-mono text-foreground">prj_...</code> project IDs or configuring webhook headers manually.
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-secondary/30 border border-border/80 space-y-1">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-purple-400">
                      <Lock className="h-3.5 w-3.5" />
                      <span>Per-Project Isolated</span>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      Each user &amp; project authorizes its own Vercel account with AES-256-GCM encryption.
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-secondary/30 border border-border/80 space-y-1">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
                      <Zap className="h-3.5 w-3.5" />
                      <span>Auto 60s Sync</span>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      Works on free Hobby &amp; Pro Vercel tiers with automatic deployment correlation.
                    </p>
                  </div>
                </div>

                {status?.isVercelOAuthConfigured ? (
                  <div className="flex flex-col sm:flex-row items-center justify-between gap-4 p-4 rounded-xl bg-primary/[0.04] border border-primary/20">
                    <div>
                      <h4 className="text-sm font-bold text-foreground">
                        Ready to Connect Vercel
                      </h4>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Click to authorize Vercel in 1 click and select your projects for{' '}
                        <span className="font-semibold text-foreground">{currentProjectName}</span>.
                      </p>
                    </div>
                    <Button
                      type="button"
                      isLoading={isConnectingVercelOAuth}
                      disabled={!currentProjectId}
                      onClick={handleConnectVercelOAuth}
                      className="bg-zinc-900 hover:bg-zinc-800 text-white dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200 border border-white/10 shadow-md"
                      leftIcon={<span className="font-bold">▲</span>}
                      rightIcon={<ExternalLink className="h-3.5 w-3.5 opacity-70" />}
                    >
                      Connect with Vercel
                    </Button>
                  </div>
                ) : (
                  <form
                    onSubmit={handleConnectVercelToken}
                    className="p-4 rounded-xl bg-secondary/30 border border-border/80 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-muted-foreground">
                        Paste a Vercel personal access token once and TracePulse will auto-discover all your Vercel projects into a dropdown (with automatic 60s sync).
                      </span>
                      <a
                        href="https://vercel.com/account/tokens"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-primary hover:underline shrink-0"
                      >
                        <span>Get Vercel Token</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                      <input
                        type="password"
                        value={vercelTokenInput}
                        onChange={(e) => setVercelTokenInput(e.target.value)}
                        placeholder="Paste Vercel Access Token..."
                        required
                        className="flex-1 h-9 px-3 rounded-lg border border-border bg-background text-xs font-mono"
                      />
                      <Button
                        type="submit"
                        size="sm"
                        variant="primary"
                        isLoading={busyId === 'connect-vercel-token'}
                        disabled={!vercelTokenInput.trim() || !currentProjectId}
                        leftIcon={<Key className="h-3.5 w-3.5" />}
                      >
                        Connect &amp; Discover Projects
                      </Button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>

          {/* ============================================================== */}
          {/* 2. RENDER 1-STEP ACCOUNT CONNECT + SERVICE DROPDOWN            */}
          {/* ============================================================== */}
          <div className="p-5 rounded-xl border border-border bg-background/50 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border/70">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-400">
                  <Server className="h-4 w-4" />
                </div>
                <div>
                  <div className="text-sm font-bold text-foreground flex items-center gap-2">
                    <span>Render Backend Services</span>
                    <span className="rounded-full bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 px-2 py-0.5 text-[10px] font-mono font-semibold uppercase">
                      Auto-Discover
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Authorize your Render workspace once and pick your backend service from a dropdown.
                  </p>
                </div>
              </div>

              {renderInstall ? (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">
                  <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                  <span>Connected: {renderInstall.accountName}</span>
                </div>
              ) : (
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-secondary border border-border text-muted-foreground">
                  Not Connected
                </span>
              )}
            </div>

            {renderInstall ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-secondary/40 border border-border">
                  <div className="text-xs">
                    <div className="font-bold text-foreground">
                      {renderInstall.accountName}
                    </div>
                    <div className="text-muted-foreground font-mono text-[11px]">
                      Encrypted workspace key active • Auto-syncing every 60s
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      size="xs"
                      variant="outline"
                      isLoading={isLoadingRenderServices}
                      onClick={() =>
                        currentProjectId && loadRenderServices(currentProjectId)
                      }
                      leftIcon={<RefreshCw className="h-3 w-3" />}
                    >
                      Refresh Services
                    </Button>
                    <Button
                      size="xs"
                      variant="outline"
                      isLoading={busyId === 'disconnect-render'}
                      onClick={handleDisconnectRender}
                      className="text-destructive hover:bg-destructive/10 hover:border-destructive/30"
                      leftIcon={<Trash2 className="h-3 w-3" />}
                    >
                      Disconnect
                    </Button>
                  </div>
                </div>

                <form
                  onSubmit={handleLinkRenderService}
                  className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3"
                >
                  <select
                    value={selectedRenderServiceId}
                    onChange={(e) => setSelectedRenderServiceId(e.target.value)}
                    className="flex-1 h-10 px-3.5 rounded-lg border border-border bg-card text-foreground text-xs sm:text-sm font-mono focus:outline-hidden focus:ring-2 focus:ring-primary"
                  >
                    <option value="">
                      -- Choose a Render service ({renderServices.length} available) --
                    </option>
                    {renderServices.map((rs) => (
                      <option key={rs.id} value={rs.id}>
                        {rs.name}
                        {rs.type ? ` (${rs.type})` : ''}
                        {rs.branch ? ` • ${rs.branch}` : ''}
                      </option>
                    ))}
                  </select>

                  <Button
                    type="submit"
                    variant="primary"
                    size="md"
                    isLoading={busyId === 'link-render'}
                    disabled={!selectedRenderServiceId}
                    leftIcon={<Plus className="h-4 w-4" />}
                  >
                    Link &amp; Sync Service
                  </Button>
                </form>
              </div>
            ) : (
              <form
                onSubmit={handleConnectRender}
                className="p-4 rounded-xl bg-secondary/30 border border-border/80 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-muted-foreground">
                    Render does not offer third-party OAuth yet — paste your Render API key once and TracePulse will auto-discover all your services into a dropdown.
                  </span>
                  <a
                    href="https://dashboard.render.com/u/settings#api-keys"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-primary hover:underline shrink-0"
                  >
                    <span>Get Render API Key</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                  <input
                    type="password"
                    value={renderApiKeyInput}
                    onChange={(e) => setRenderApiKeyInput(e.target.value)}
                    placeholder="Paste Render API Key (rnd_...)"
                    required
                    className="flex-1 h-9 px-3 rounded-lg border border-border bg-background text-xs font-mono"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    variant="primary"
                    isLoading={busyId === 'connect-render'}
                    disabled={!renderApiKeyInput.trim() || !currentProjectId}
                    leftIcon={<Key className="h-3.5 w-3.5" />}
                  >
                    Connect &amp; Discover Services
                  </Button>
                </div>
              </form>
            )}
          </div>

          {/* ============================================================== */}
          {/* 3. LINKED SERVICES / PROJECTS LIST                             */}
          {/* ============================================================== */}
          {connections.length > 0 && (
            <div className="space-y-3">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Active Linked Services for {currentProjectName}
              </h4>

              <div className="divide-y divide-border/70 rounded-xl border border-border bg-background/50">
                {connections.map((conn) => (
                  <div
                    key={conn.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="rounded bg-primary/10 border border-primary/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-primary">
                          {conn.provider}
                        </span>
                        <span className="text-sm font-bold text-foreground">
                          {conn.displayName}
                        </span>
                        {conn.externalServiceId && (
                          <span className="text-[11px] font-mono text-muted-foreground">
                            ({conn.externalServiceId})
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-muted-foreground flex flex-wrap items-center gap-2">
                        {conn.lastSyncedAt && (
                          <span>Last synced {timeAgo(conn.lastSyncedAt)}</span>
                        )}
                        {conn.lastWebhookAt && (
                          <span>• Last webhook {timeAgo(conn.lastWebhookAt)}</span>
                        )}
                        {conn.lastError && (
                          <span className="text-destructive">• {conn.lastError}</span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap shrink-0">
                      <Button
                        variant="outline"
                        size="xs"
                        isLoading={busyId === `test-${conn.id}`}
                        onClick={() => handleSimulateTest(conn)}
                        leftIcon={<Sparkles className="h-3 w-3 text-amber-400" />}
                      >
                        Simulate Deploy
                      </Button>

                      {conn.provider !== 'CUSTOM' && conn.hasApiToken && (
                        <Button
                          variant="outline"
                          size="xs"
                          isLoading={busyId === `sync-${conn.id}`}
                          onClick={() => handleSync(conn)}
                          leftIcon={<RefreshCw className="h-3 w-3 text-primary" />}
                        >
                          Sync Now
                        </Button>
                      )}

                      <Button
                        variant="outline"
                        size="xs"
                        isLoading={busyId === `delete-${conn.id}`}
                        onClick={() => handleDelete(conn)}
                        className="text-destructive hover:bg-destructive/10 hover:border-destructive/30"
                        leftIcon={<Trash2 className="h-3 w-3" />}
                      >
                        Remove
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* 4. ADVANCED: MANUAL SIGNED WEBHOOKS & CI/CD (COLLAPSIBLE)      */}
          {/* ============================================================== */}
          <div className="pt-2 border-t border-border/70">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors"
            >
              {showAdvanced ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
              <Webhook className="h-3.5 w-3.5" />
              <span>Advanced: Manual Signed Webhook URLs &amp; Custom CI/CD</span>
            </button>

            {showAdvanced && (
              <div className="mt-4 space-y-4 p-4 rounded-xl border border-border bg-secondary/20">
                <form
                  onSubmit={handleCreateWebhookConnection}
                  className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
                >
                  <select
                    value={customProvider}
                    onChange={(e) => setCustomProvider(e.target.value as DeployProvider)}
                    className="h-9 px-3 rounded-lg border border-border bg-background text-xs font-mono"
                  >
                    <option value="VERCEL">VERCEL Webhook</option>
                    <option value="RENDER">RENDER Webhook</option>
                    <option value="CUSTOM">CUSTOM CI/CD</option>
                  </select>
                  <input
                    type="text"
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    placeholder="Service name (e.g. github-actions-api)"
                    required
                    className="flex-1 h-9 px-3 rounded-lg border border-border bg-background text-xs"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    variant="outline"
                    isLoading={busyId === 'create-advanced'}
                    disabled={!customName.trim() || !currentProjectId}
                    leftIcon={<Plus className="h-3.5 w-3.5" />}
                  >
                    Generate Webhook
                  </Button>
                </form>

                {connections.map((conn) => {
                  const secretValue = revealedSecrets[conn.id];
                  return (
                    <div
                      key={`adv-${conn.id}`}
                      className="p-3 rounded-lg border border-border bg-background/60 space-y-2 text-[11px]"
                    >
                      <div className="font-semibold text-foreground">
                        {conn.displayName} ({conn.provider})
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-muted-foreground break-all">
                        <span>{conn.webhookUrl}</span>
                        <button
                          type="button"
                          onClick={() => handleCopy(conn.webhookUrl, `url-${conn.id}`)}
                          className="inline-flex items-center gap-1 text-primary hover:underline shrink-0"
                        >
                          {copiedKey === `url-${conn.id}` ? (
                            <>
                              <Check className="h-3 w-3" /> Copied
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" /> Copy URL
                            </>
                          )}
                        </button>
                      </div>
                      {conn.provider !== 'CUSTOM' && (
                        <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
                          <span className="text-foreground">
                            Secret: {secretValue || '••••••••••••••••••••••••'}
                          </span>
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => handleToggleSecret(conn.id)}
                              className="inline-flex items-center gap-1 text-foreground hover:text-primary"
                            >
                              {secretValue ? (
                                <>
                                  <EyeOff className="h-3 w-3" /> Hide
                                </>
                              ) : (
                                <>
                                  <Eye className="h-3 w-3" /> Reveal
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRotateSecret(conn)}
                              className="inline-flex items-center gap-1 text-amber-500 hover:underline"
                            >
                              <RotateCw className="h-3 w-3" /> Rotate
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}
