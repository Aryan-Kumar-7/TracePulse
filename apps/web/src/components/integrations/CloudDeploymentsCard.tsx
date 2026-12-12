'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  Rocket,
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
import { cn } from '@/lib/utils';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/components/ui/Toast';
import { VercelConnectionPanel } from './VercelConnectionPanel';
import { RenderConnectionPanel } from './RenderConnectionPanel';
import { DeployConnectionsList } from './DeployConnectionsList';
import { AdvancedWebhooksPanel } from './AdvancedWebhooksPanel';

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
  const { toast } = useToast();

  const [status, setStatus] = useState<DeployIntegrationsStatus | null>(null);
  const [connections, setConnections] = useState<DeployConnectionView[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [subTab, setSubTab] = useState<'providers' | 'linked' | 'webhooks'>('providers');

  // Vercel & Render discovery
  const [vercelProjects, setVercelProjects] = useState<DiscoveredVercelProject[]>([]);
  const [isLoadingVercelProjects, setIsLoadingVercelProjects] = useState(false);
  const [isConnectingVercelOAuth, setIsConnectingVercelOAuth] = useState(false);

  const [renderServices, setRenderServices] = useState<DiscoveredRenderService[]>([]);
  const [isLoadingRenderServices, setIsLoadingRenderServices] = useState(false);

  // Per-connection secrets & confirmations
  const [revealedSecrets, setRevealedSecrets] = useState<Record<string, string>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [confirmDisconnectVercel, setConfirmDisconnectVercel] = useState(false);
  const [confirmDisconnectRender, setConfirmDisconnectRender] = useState(false);
  const [connectionToDelete, setConnectionToDelete] = useState<DeployConnectionView | null>(null);
  const [connectionToRotate, setConnectionToRotate] = useState<DeployConnectionView | null>(null);

  const requestSeqRef = useRef(0);

  const vercelCallbackStatus = searchParams.get('vercel');
  const vercelCallbackAccount = searchParams.get('account');
  const vercelCallbackProjectId = searchParams.get('projectId');
  const vercelCallbackError = searchParams.get('vercel_error');

  const loadVercelProjects = useCallback(async (targetProjectId: string, seq?: number) => {
    try {
      setIsLoadingVercelProjects(true);
      const res = await api.listVercelProjects(targetProjectId);
      if (seq !== undefined && requestSeqRef.current !== seq) return;
      setVercelProjects(res.projects || []);
    } catch (err: any) {
      if (seq !== undefined && requestSeqRef.current !== seq) return;
      setVercelProjects([]);
      setFeedback({
        type: 'error',
        text: err?.message || 'Unable to load projects from connected Vercel account.',
      });
    } finally {
      if (seq === undefined || requestSeqRef.current === seq) {
        setIsLoadingVercelProjects(false);
      }
    }
  }, []);

  const loadRenderServices = useCallback(async (targetProjectId: string, seq?: number) => {
    try {
      setIsLoadingRenderServices(true);
      const res = await api.listRenderServices(targetProjectId);
      if (seq !== undefined && requestSeqRef.current !== seq) return;
      setRenderServices(res.services || []);
    } catch (err: any) {
      if (seq !== undefined && requestSeqRef.current !== seq) return;
      setRenderServices([]);
      setFeedback({
        type: 'error',
        text: err?.message || 'Unable to load services from connected Render account.',
      });
    } finally {
      if (seq === undefined || requestSeqRef.current === seq) {
        setIsLoadingRenderServices(false);
      }
    }
  }, []);

  const loadStatus = useCallback(
    async (targetId?: string) => {
      const id = targetId || projectId;
      const seq = ++requestSeqRef.current;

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
        if (requestSeqRef.current !== seq) return;

        setStatus(res);
        setConnections(res.connections || []);

        if (res.project?.vercelInstallation && res.project.id) {
          await loadVercelProjects(res.project.id, seq);
        } else {
          setVercelProjects([]);
        }

        if (requestSeqRef.current !== seq) return;

        if (res.project?.renderInstallation && res.project.id) {
          await loadRenderServices(res.project.id, seq);
        } else {
          setRenderServices([]);
        }
      } catch (err: any) {
        if (requestSeqRef.current !== seq) return;
        setFeedback({
          type: 'error',
          text: err?.message || 'Failed to load cloud deployment integrations.',
        });
      } finally {
        if (requestSeqRef.current === seq) {
          setIsLoading(false);
        }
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
      const msg = vercelCallbackAccount
        ? `Connected Vercel account "${vercelCallbackAccount}"! Pick a Vercel project from the dropdown below.`
        : 'Vercel connected! Pick a Vercel project from the dropdown below.';
      setFeedback({ type: 'success', text: msg });
      toast({ variant: 'success', title: 'Vercel connected', description: msg });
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
    toast,
  ]);

  useEffect(() => {
    setFeedback(null);
    setRevealedSecrets({});
    loadStatus(projectId);
  }, [projectId, loadStatus]);

  const currentProjectId = projectId || status?.project?.id;
  const currentProjectName = status?.project?.name || projectName || 'this project';

  const handleConnectVercelOAuth = async () => {
    if (!currentProjectId) return;
    try {
      setIsConnectingVercelOAuth(true);
      setFeedback(null);
      const res = await api.getVercelOAuthUrl(currentProjectId);
      window.location.href = res.url;
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to initiate Vercel OAuth.',
      });
      setIsConnectingVercelOAuth(false);
    }
  };

  const handleConnectVercelToken = async (token: string): Promise<boolean> => {
    if (!currentProjectId) return false;
    try {
      setBusyId('connect-vercel-token');
      setFeedback(null);
      await api.connectVercelWithToken(currentProjectId, token);
      setFeedback({
        type: 'success',
        text: 'Vercel account connected! Select your Vercel project from the dropdown below.',
      });
      toast({ variant: 'success', title: 'Vercel account connected' });
      await loadStatus(currentProjectId);
      return true;
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to connect Vercel account.',
      });
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const handleLinkVercelProject = async (
    vercelProjectId: string,
    vercelProjectName: string,
  ): Promise<boolean> => {
    if (!currentProjectId) return false;
    try {
      setBusyId('link-vercel');
      setFeedback(null);
      const res = await api.linkVercelProject(
        currentProjectId,
        vercelProjectId,
        vercelProjectName,
      );
      setFeedback({
        type: 'success',
        text: `Linked Vercel project "${vercelProjectName}" and synced ${res.syncedCount} deployment${res.syncedCount === 1 ? '' : 's'}. Automatic 60s sync is active.`,
      });
      toast({
        variant: 'success',
        title: `Linked ${vercelProjectName}`,
        description: `Synced ${res.syncedCount} deployment(s).`,
      });
      await loadStatus(currentProjectId);
      return true;
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to link Vercel project.',
      });
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const handleDisconnectVercel = async () => {
    if (!currentProjectId) return;
    try {
      setBusyId('disconnect-vercel');
      setFeedback(null);
      await api.disconnectVercel(currentProjectId);
      setConfirmDisconnectVercel(false);
      setFeedback({ type: 'success', text: 'Vercel account disconnected.' });
      toast({ variant: 'success', title: 'Vercel disconnected' });
      await loadStatus(currentProjectId);
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to disconnect Vercel.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleConnectRender = async (apiKey: string): Promise<boolean> => {
    if (!currentProjectId) return false;
    try {
      setBusyId('connect-render');
      setFeedback(null);
      await api.connectRenderAccount(currentProjectId, apiKey);
      setFeedback({
        type: 'success',
        text: 'Render workspace connected! Select your Render service from the dropdown below.',
      });
      toast({ variant: 'success', title: 'Render workspace connected' });
      await loadStatus(currentProjectId);
      return true;
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to connect Render workspace.',
      });
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const handleLinkRenderService = async (
    renderServiceId: string,
    renderServiceName: string,
  ): Promise<boolean> => {
    if (!currentProjectId) return false;
    try {
      setBusyId('link-render');
      setFeedback(null);
      const res = await api.linkRenderService(
        currentProjectId,
        renderServiceId,
        renderServiceName,
      );
      setFeedback({
        type: 'success',
        text: `Linked Render service "${renderServiceName}" and synced ${res.syncedCount} deployment${res.syncedCount === 1 ? '' : 's'}. Automatic 60s sync is active.`,
      });
      toast({
        variant: 'success',
        title: `Linked ${renderServiceName}`,
        description: `Synced ${res.syncedCount} deployment(s).`,
      });
      await loadStatus(currentProjectId);
      return true;
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to link Render service.',
      });
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const handleDisconnectRender = async () => {
    if (!currentProjectId) return;
    try {
      setBusyId('disconnect-render');
      setFeedback(null);
      await api.disconnectRender(currentProjectId);
      setConfirmDisconnectRender(false);
      setFeedback({ type: 'success', text: 'Render workspace disconnected.' });
      toast({ variant: 'success', title: 'Render disconnected' });
      await loadStatus(currentProjectId);
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to disconnect Render.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateWebhookConnection = async (
    provider: DeployProvider,
    displayName: string,
  ): Promise<boolean> => {
    if (!currentProjectId) return false;
    try {
      setBusyId('create-advanced');
      setFeedback(null);
      const res = await api.createDeployConnection({
        projectId: currentProjectId,
        provider,
        displayName,
      });
      setRevealedSecrets((prev) => ({
        ...prev,
        [res.connection.id]: res.webhookSecret,
      }));
      setFeedback({
        type: 'success',
        text: `Created ${res.connection.provider} webhook endpoint for "${res.connection.displayName}".`,
      });
      toast({
        variant: 'success',
        title: 'Webhook endpoint created',
        description: res.connection.displayName,
      });
      await loadStatus(currentProjectId);
      return true;
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to create webhook connection.',
      });
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const handleSync = async (conn: DeployConnectionView) => {
    try {
      setBusyId(`sync-${conn.id}`);
      setFeedback(null);
      const res = await api.syncDeployConnection(conn.id);
      const msg = `Synced ${res.syncedCount} deployment${res.syncedCount === 1 ? '' : 's'} from ${conn.provider} (${conn.displayName}).`;
      setFeedback({ type: 'success', text: msg });
      toast({ variant: 'success', title: 'Deployments synced', description: msg });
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
      const msg = `Simulated ${res.deployment.provider} deploy (${res.deployment.externalDeployId}) for "${res.deployment.serviceName}".`;
      setFeedback({ type: 'success', text: msg });
      toast({ variant: 'success', title: 'Simulated deploy recorded', description: msg });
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

  const handleConfirmDelete = async () => {
    if (!connectionToDelete) return;
    const conn = connectionToDelete;
    try {
      setBusyId(`delete-${conn.id}`);
      setFeedback(null);
      await api.deleteDeployConnection(conn.id);
      setConnectionToDelete(null);
      setFeedback({ type: 'success', text: `Removed "${conn.displayName}".` });
      toast({ variant: 'success', title: `Removed "${conn.displayName}"` });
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

  const handleConfirmRotateSecret = async () => {
    if (!connectionToRotate) return;
    const conn = connectionToRotate;
    try {
      setBusyId(`rotate-${conn.id}`);
      const res = await api.rotateDeploySecret(conn.id);
      setRevealedSecrets((prev) => ({
        ...prev,
        [conn.id]: res.webhookSecret,
      }));
      setConnectionToRotate(null);
      setFeedback({
        type: 'success',
        text: `Rotated signing secret for "${conn.displayName}".`,
      });
      toast({ variant: 'success', title: 'Webhook secret rotated', description: conn.displayName });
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

  return (
    <Card className="p-6 sm:p-8 border-border bg-card/70 backdrop-blur-sm space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-border/80">
        <div className="flex items-center gap-3.5">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-tr from-indigo-600 to-cyan-500 text-white border border-border shadow-md shrink-0">
            <Rocket className="h-6 w-6" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-lg font-bold text-foreground tracking-tight">
                Cloud Deployments (Vercel &amp; Render)
              </h3>
              <span className="rounded-full bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 border border-indigo-500/20 px-2 py-0.5 text-[10px] font-semibold uppercase font-mono">
                1-Click Discovery
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Connect your Vercel or Render account once and pick the project/service from a
              dropdown for <span className="font-semibold text-foreground">{currentProjectName}</span>.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {connections.length > 0 && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-400">
              <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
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
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={cn(
            'p-3.5 rounded-xl border flex items-center justify-between gap-3 text-xs',
            feedback.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-400'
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
            aria-label="Dismiss message"
          >
            ✕
          </button>
        </div>
      )}

      {isLoading ? (
        <div className="space-y-4">
          <Skeleton className="h-36 w-full rounded-xl" />
          <Skeleton className="h-36 w-full rounded-xl" />
        </div>
      ) : (
        <Tabs value={subTab} onValueChange={(v) => setSubTab(v as typeof subTab)}>
          <TabsList className="flex flex-wrap h-auto w-full sm:w-auto justify-start gap-1 p-1">
            <TabsTrigger value="providers">Providers (Vercel &amp; Render)</TabsTrigger>
            <TabsTrigger value="linked">Linked Services ({connections.length})</TabsTrigger>
            <TabsTrigger value="webhooks">Webhooks &amp; CI/CD</TabsTrigger>
          </TabsList>

          <TabsContent value="providers" className="space-y-6 mt-4">
            <VercelConnectionPanel
              projectId={currentProjectId}
              projectName={currentProjectName}
              installation={vercelInstall}
              isOAuthConfigured={status?.isVercelOAuthConfigured}
              projects={vercelProjects}
              isLoadingProjects={isLoadingVercelProjects}
              isConnectingOAuth={isConnectingVercelOAuth}
              busyId={busyId}
              onConnectOAuth={handleConnectVercelOAuth}
              onConnectToken={handleConnectVercelToken}
              onRefreshProjects={() => currentProjectId && loadVercelProjects(currentProjectId)}
              onLinkProject={handleLinkVercelProject}
              onRequestDisconnect={() => setConfirmDisconnectVercel(true)}
            />

            <RenderConnectionPanel
              projectId={currentProjectId}
              installation={renderInstall}
              services={renderServices}
              isLoadingServices={isLoadingRenderServices}
              busyId={busyId}
              onConnectAccount={handleConnectRender}
              onRefreshServices={() => currentProjectId && loadRenderServices(currentProjectId)}
              onLinkService={handleLinkRenderService}
              onRequestDisconnect={() => setConfirmDisconnectRender(true)}
            />
          </TabsContent>

          <TabsContent value="linked" className="mt-4">
            <DeployConnectionsList
              projectName={currentProjectName}
              connections={connections}
              busyId={busyId}
              onSimulateTest={handleSimulateTest}
              onSync={handleSync}
              onRequestDelete={setConnectionToDelete}
            />
          </TabsContent>

          <TabsContent value="webhooks" className="mt-4">
            <AdvancedWebhooksPanel
              projectId={currentProjectId}
              connections={connections}
              revealedSecrets={revealedSecrets}
              copiedKey={copiedKey}
              busyId={busyId}
              onCreateWebhook={handleCreateWebhookConnection}
              onToggleSecret={handleToggleSecret}
              onRequestRotateSecret={setConnectionToRotate}
              onCopy={handleCopy}
            />
          </TabsContent>
        </Tabs>
      )}

      {/* Confirmation Dialogs */}
      <ConfirmDialog
        open={confirmDisconnectVercel}
        onOpenChange={setConfirmDisconnectVercel}
        title="Disconnect Vercel account?"
        description={`Disconnecting Vercel from "${currentProjectName}" will stop automatic deployment syncing for linked Vercel projects.`}
        confirmLabel="Disconnect Vercel"
        isLoading={busyId === 'disconnect-vercel'}
        onConfirm={handleDisconnectVercel}
      />

      <ConfirmDialog
        open={confirmDisconnectRender}
        onOpenChange={setConfirmDisconnectRender}
        title="Disconnect Render workspace?"
        description={`Disconnecting Render from "${currentProjectName}" will stop automatic deployment syncing for linked Render services.`}
        confirmLabel="Disconnect Render"
        isLoading={busyId === 'disconnect-render'}
        onConfirm={handleDisconnectRender}
      />

      <ConfirmDialog
        open={Boolean(connectionToDelete)}
        onOpenChange={(open) => {
          if (!open) setConnectionToDelete(null);
        }}
        title="Remove deployment connection?"
        description={
          connectionToDelete
            ? `Remove "${connectionToDelete.displayName}" (${connectionToDelete.provider}) from ${currentProjectName}?`
            : ''
        }
        confirmLabel="Remove Connection"
        isLoading={Boolean(connectionToDelete && busyId === `delete-${connectionToDelete.id}`)}
        onConfirm={handleConfirmDelete}
      />

      <ConfirmDialog
        open={Boolean(connectionToRotate)}
        onOpenChange={(open) => {
          if (!open) setConnectionToRotate(null);
        }}
        title="Rotate webhook signing secret?"
        description={
          connectionToRotate
            ? `Rotating the signing secret for "${connectionToRotate.displayName}" will immediately invalidate the previous secret in any CI/CD webhook configuration.`
            : ''
        }
        confirmLabel="Rotate Secret"
        variant="default"
        isLoading={Boolean(connectionToRotate && busyId === `rotate-${connectionToRotate.id}`)}
        onConfirm={handleConfirmRotateSecret}
      />
    </Card>
  );
}
