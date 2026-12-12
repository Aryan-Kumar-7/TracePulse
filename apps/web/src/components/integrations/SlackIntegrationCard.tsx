'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Hash,
  Info,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Zap,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import type {
  AlertSeverity,
  NotificationChannelItem,
  SlackIntegrationStatus,
  SlackWorkspaceChannel,
} from '@/lib/types';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/Toast';
import { SlackChannelForm } from './SlackChannelForm';
import { SlackChannelsList } from './SlackChannelsList';

export interface SlackIntegrationCardProps {
  projectId?: string;
  projectName?: string;
}

export function SlackIntegrationCard({
  projectId,
  projectName,
}: SlackIntegrationCardProps) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { projects, setActiveProject } = useAuth();
  const { toast } = useToast();

  const [status, setStatus] = useState<SlackIntegrationStatus | null>(null);
  const [channels, setChannels] = useState<NotificationChannelItem[]>([]);
  const [workspaceChannels, setWorkspaceChannels] = useState<SlackWorkspaceChannel[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingWorkspaceChannels, setIsLoadingWorkspaceChannels] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isDisconnecting, setIsDisconnecting] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDisconnectOpen, setConfirmDisconnectOpen] = useState(false);
  const [channelToDelete, setChannelToDelete] = useState<NotificationChannelItem | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const requestSeqRef = useRef(0);

  const slackCallbackStatus = searchParams.get('slack');
  const slackCallbackTeam = searchParams.get('team');
  const slackCallbackChannel = searchParams.get('channel');
  const slackCallbackProjectId = searchParams.get('projectId');
  const slackCallbackError = searchParams.get('slack_error');

  const loadWorkspaceChannels = useCallback(
    async (targetProjectId: string, seq?: number) => {
      try {
        setIsLoadingWorkspaceChannels(true);
        const res = await api.getSlackWorkspaceChannels(targetProjectId);
        if (seq !== undefined && requestSeqRef.current !== seq) return;
        setWorkspaceChannels(res.channels || []);
      } catch (err: any) {
        if (seq !== undefined && requestSeqRef.current !== seq) return;
        setWorkspaceChannels([]);
        setFeedback({
          type: 'error',
          text: err?.message || 'Unable to load channels from connected Slack workspace.',
        });
      } finally {
        if (seq === undefined || requestSeqRef.current === seq) {
          setIsLoadingWorkspaceChannels(false);
        }
      }
    },
    [],
  );

  const loadStatus = useCallback(
    async (targetId?: string) => {
      const idToLoad = targetId || projectId;
      const seq = ++requestSeqRef.current;

      if (!idToLoad) {
        setStatus(null);
        setChannels([]);
        setWorkspaceChannels([]);
        setIsLoading(false);
        return;
      }

      try {
        setIsLoading(true);
        const res = await api.getSlackStatus(idToLoad);
        if (requestSeqRef.current !== seq) return;

        setStatus(res);
        setChannels(res.project?.id ? res.channels || [] : []);

        if (res.project?.slackInstallation && res.project.id) {
          await loadWorkspaceChannels(res.project.id, seq);
        } else {
          setWorkspaceChannels([]);
        }
      } catch (err: any) {
        if (requestSeqRef.current !== seq) return;
        setFeedback({
          type: 'error',
          text: err?.message || 'Failed to load Slack integration status.',
        });
      } finally {
        if (requestSeqRef.current === seq) {
          setIsLoading(false);
        }
      }
    },
    [projectId, loadWorkspaceChannels],
  );

  // Handle OAuth callback query parameters once
  useEffect(() => {
    if (
      slackCallbackStatus === 'connected' ||
      slackCallbackStatus === 'webhook_connected'
    ) {
      if (slackCallbackProjectId && slackCallbackProjectId !== projectId) {
        const matched = projects.find((p) => p.id === slackCallbackProjectId);
        if (matched) setActiveProject(matched);
      }

      const text =
        slackCallbackStatus === 'webhook_connected'
          ? `Connected Slack webhook channel ${slackCallbackChannel || ''} from "${slackCallbackTeam || 'Slack'}". Click "Send Test Alert" to verify.`
          : slackCallbackTeam
            ? `Connected Slack workspace "${slackCallbackTeam}"! Pick a channel below to receive alerts.`
            : 'Slack workspace connected! Pick a channel below to receive alerts.';

      setFeedback({ type: 'success', text });
      toast({ variant: 'success', title: 'Slack connected', description: text });
      router.replace('/settings/integrations');
      loadStatus(slackCallbackProjectId || projectId);
      return;
    }

    if (slackCallbackError) {
      setFeedback({
        type: 'error',
        text: `Slack connection failed: ${slackCallbackError}`,
      });
      router.replace('/settings/integrations');
    }
  }, [
    slackCallbackStatus,
    slackCallbackTeam,
    slackCallbackChannel,
    slackCallbackProjectId,
    slackCallbackError,
    projectId,
    projects,
    setActiveProject,
    router,
    loadStatus,
    toast,
  ]);

  useEffect(() => {
    setFeedback(null);
    loadStatus(projectId);
  }, [projectId, loadStatus]);

  const handleConnectSlack = async (mode: 'bot' | 'webhook' = 'bot') => {
    const targetProjectId = projectId || status?.project?.id;
    if (!targetProjectId) return;

    try {
      setIsConnecting(true);
      setFeedback(null);
      const res = await api.getSlackOAuthUrl(targetProjectId, mode);
      window.location.href = res.url;
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to initiate Slack OAuth.',
      });
      setIsConnecting(false);
    }
  };

  const handleDisconnectSlack = async () => {
    const targetProjectId = projectId || status?.project?.id;
    if (!targetProjectId) return;

    try {
      setIsDisconnecting(true);
      setFeedback(null);
      await api.disconnectSlack(targetProjectId);
      setConfirmDisconnectOpen(false);
      setWorkspaceChannels([]);
      setFeedback({ type: 'success', text: 'Slack workspace disconnected.' });
      toast({ variant: 'success', title: 'Slack workspace disconnected' });
      await loadStatus(targetProjectId);
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to disconnect Slack workspace.',
      });
    } finally {
      setIsDisconnecting(false);
    }
  };

  const handleAddWorkspaceChannel = async (payload: {
    channelId: string;
    channelName: string;
    minSeverity: AlertSeverity;
    alertOnOpen: boolean;
    alertOnResolve: boolean;
  }): Promise<boolean> => {
    const targetProjectId = projectId || status?.project?.id;
    if (!targetProjectId) return false;

    try {
      setIsSubmitting(true);
      setFeedback(null);
      await api.createSlackChannel({
        projectId: targetProjectId,
        name: `#${payload.channelName}`,
        slackChannelId: payload.channelId,
        slackChannelName: payload.channelName,
        minSeverity: payload.minSeverity,
        alertOnOpen: payload.alertOnOpen,
        alertOnResolve: payload.alertOnResolve,
      });

      setFeedback({
        type: 'success',
        text: `Added #${payload.channelName} for incident alerts. Click "Send Test Alert" to verify.`,
      });
      toast({
        variant: 'success',
        title: `Added #${payload.channelName}`,
        description: 'Channel configured for incident alerts.',
      });
      await loadStatus(targetProjectId);
      return true;
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to add Slack channel.',
      });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleEnabled = async (channel: NotificationChannelItem) => {
    try {
      setTogglingId(channel.id);
      setFeedback(null);
      const res = await api.updateSlackChannel(channel.id, {
        isEnabled: !channel.isEnabled,
      });
      setChannels((prev) => prev.map((c) => (c.id === channel.id ? res.channel : c)));
      toast({
        variant: 'info',
        title: res.channel.isEnabled ? `Enabled ${channel.name}` : `Paused ${channel.name}`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to update Slack channel.',
      });
    } finally {
      setTogglingId(null);
    }
  };

  const handleTestChannel = async (channel: NotificationChannelItem) => {
    try {
      setTestingId(channel.id);
      setFeedback(null);
      const res = await api.testSlackChannel(channel.id);
      setChannels((prev) => prev.map((c) => (c.id === channel.id ? res.channel : c)));
      if (res.success) {
        const msg = `Test alert delivered to "${channel.name}". Check your Slack channel.`;
        setFeedback({ type: 'success', text: msg });
        toast({ variant: 'success', title: 'Test alert sent', description: channel.name });
      } else {
        setFeedback({
          type: 'error',
          text: res.error || `Test alert failed for "${channel.name}".`,
        });
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to send test alert.',
      });
    } finally {
      setTestingId(null);
    }
  };

  const handleConfirmDeleteChannel = async () => {
    if (!channelToDelete) return;
    const channel = channelToDelete;

    try {
      setDeletingId(channel.id);
      setFeedback(null);
      await api.deleteSlackChannel(channel.id);
      setChannels((prev) => prev.filter((c) => c.id !== channel.id));
      setChannelToDelete(null);
      setFeedback({ type: 'success', text: `Removed Slack channel "${channel.name}".` });
      toast({ variant: 'success', title: `Removed ${channel.name}` });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to delete Slack channel.',
      });
    } finally {
      setDeletingId(null);
    }
  };

  const installation = status?.project?.slackInstallation;
  const activeCount = channels.filter((c) => c.isEnabled).length;
  const currentProjectName = status?.project?.name || projectName || 'this project';

  return (
    <Card className="p-6 sm:p-8 border-border bg-card/70 backdrop-blur-sm space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-border/80">
        <div className="flex items-center gap-3.5">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#4A154B] text-white border border-border shadow-md shrink-0">
            <Hash className="h-6 w-6" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-lg font-bold text-foreground tracking-tight">
                Slack Integration
              </h3>
              <span className="rounded-full bg-purple-500/10 text-purple-700 dark:text-purple-400 border border-purple-500/20 px-2 py-0.5 text-[10px] font-semibold uppercase font-mono">
                1-Click App
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Connect your Slack workspace once and route real-time incident alerts &amp; thread
              replies for <span className="font-semibold text-foreground">{currentProjectName}</span>.
            </p>
          </div>
        </div>

        <div className="shrink-0">
          {installation ? (
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-400">
              <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
              <span>Connected to {installation.teamName}</span>
            </div>
          ) : activeCount > 0 ? (
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-amber-500/15 border border-amber-500/30 text-amber-700 dark:text-amber-400">
              <span>{activeCount} Webhook Active</span>
            </div>
          ) : (
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-secondary border border-border text-muted-foreground">
              <span>Not Connected</span>
            </div>
          )}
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
            className="text-xs opacity-70 hover:opacity-100"
            aria-label="Dismiss message"
          >
            ✕
          </button>
        </div>
      )}

      {/* Workspace Connection State */}
      {isLoading ? (
        <Skeleton className="h-28 w-full rounded-xl" />
      ) : installation ? (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-xl bg-secondary/40 border border-border">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#4A154B] text-white font-bold">
                {installation.teamName.slice(0, 2).toUpperCase()}
              </div>
              <div>
                <div className="text-sm font-bold text-foreground">{installation.teamName}</div>
                <div className="text-xs text-muted-foreground font-mono">
                  Team ID: {installation.teamId}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                isLoading={isLoadingWorkspaceChannels}
                onClick={() => status?.project?.id && loadWorkspaceChannels(status.project.id)}
                leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              >
                Refresh Channels
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                isLoading={isDisconnecting}
                onClick={() => setConfirmDisconnectOpen(true)}
                leftIcon={<Trash2 className="h-3.5 w-3.5 text-destructive" />}
                className="text-destructive hover:bg-destructive/10 hover:border-destructive/30"
              >
                Disconnect
              </Button>
            </div>
          </div>

          <SlackChannelForm
            teamName={installation.teamName}
            workspaceChannels={workspaceChannels}
            isSubmitting={isSubmitting}
            onSubmit={handleAddWorkspaceChannel}
          />
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl bg-secondary/30 border border-border/80 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-primary">
                <ShieldCheck className="h-4 w-4" />
                <span>Zero Manual Webhooks</span>
              </div>
              <p className="text-xs text-muted-foreground">
                Authorize your Slack workspace in one click—no Slack App setup or URL copying
                required.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-secondary/30 border border-border/80 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-purple-700 dark:text-purple-400">
                <Hash className="h-4 w-4" />
                <span>Multi-Channel Routing</span>
              </div>
              <p className="text-xs text-muted-foreground">
                Route critical P1 outages to on-call channels and P2/P3 alerts to engineering feeds.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-secondary/30 border border-border/80 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                <Zap className="h-4 w-4" />
                <span>Threaded Resolutions</span>
              </div>
              <p className="text-xs text-muted-foreground">
                Resolution updates reply directly in the original incident thread to keep channels
                tidy.
              </p>
            </div>
          </div>

          {status?.isOAuthConfigured ? (
            <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 p-5 rounded-xl bg-primary/[0.04] border border-primary/20">
              <div>
                <h4 className="text-sm font-bold text-foreground">Ready to Connect Slack</h4>
                <p className="text-xs text-muted-foreground mt-0.5 max-w-xl">
                  Choose full workspace OAuth (channel dropdown &amp; threaded resolutions) or
                  lightweight 1-click channel webhook OAuth for{' '}
                  <span className="font-semibold text-foreground">{currentProjectName}</span>.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {(status.oauthModes?.bot ?? true) && (
                  <Button
                    type="button"
                    variant="primary"
                    size="md"
                    isLoading={isConnecting}
                    onClick={() => handleConnectSlack('bot')}
                    className="bg-[#4A154B] hover:bg-[#5c1b5d] text-white border border-border shadow-lg"
                    leftIcon={<Hash className="h-4 w-4" />}
                    rightIcon={<ExternalLink className="h-3.5 w-3.5 opacity-75" />}
                  >
                    Connect Workspace (Bot App)
                  </Button>
                )}

                {(status.oauthModes?.webhook ?? true) && (
                  <Button
                    type="button"
                    variant="outline"
                    size="md"
                    isLoading={isConnecting}
                    onClick={() => handleConnectSlack('webhook')}
                    leftIcon={<Plus className="h-4 w-4 text-primary" />}
                    rightIcon={<ExternalLink className="h-3.5 w-3.5 opacity-75" />}
                  >
                    1-Click Webhook OAuth
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <div className="p-5 rounded-xl bg-secondary/40 border border-border space-y-2 text-xs sm:text-sm">
              <div className="flex items-center gap-2 font-semibold text-foreground">
                <Info className="h-4 w-4 text-primary shrink-0" />
                <span>Slack Integration Currently Unavailable</span>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                1-Click Slack OAuth is not currently enabled on this TracePulse instance. Please
                contact your platform or workspace administrator to configure the TracePulse Slack
                App.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Configured Channels List */}
      <SlackChannelsList
        channels={channels}
        togglingId={togglingId}
        testingId={testingId}
        deletingId={deletingId}
        onToggleEnabled={handleToggleEnabled}
        onTestChannel={handleTestChannel}
        onRequestDelete={setChannelToDelete}
      />

      <ConfirmDialog
        open={confirmDisconnectOpen}
        onOpenChange={setConfirmDisconnectOpen}
        title="Disconnect Slack workspace?"
        description="OAuth-based Slack channel alerts and threaded resolution replies for this project will stop immediately."
        confirmLabel="Disconnect Slack"
        isLoading={isDisconnecting}
        onConfirm={handleDisconnectSlack}
      />

      <ConfirmDialog
        open={Boolean(channelToDelete)}
        onOpenChange={(open) => {
          if (!open) setChannelToDelete(null);
        }}
        title="Remove Slack alert channel?"
        description={
          channelToDelete
            ? `Stop sending incident alerts to "${channelToDelete.name}" for ${currentProjectName}?`
            : ''
        }
        confirmLabel="Remove Channel"
        isLoading={Boolean(channelToDelete && deletingId === channelToDelete.id)}
        onConfirm={handleConfirmDeleteChannel}
      />
    </Card>
  );
}
