'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Hash,
  Info,
  Lock,
  Plus,
  RefreshCw,
  Send,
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
import { timeAgo } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/card';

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

  const [status, setStatus] = useState<SlackIntegrationStatus | null>(null);
  const [channels, setChannels] = useState<NotificationChannelItem[]>([]);
  const [workspaceChannels, setWorkspaceChannels] = useState<SlackWorkspaceChannel[]>([]);
  const [selectedSlackChannelId, setSelectedSlackChannelId] = useState<string>('');
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingWorkspaceChannels, setIsLoadingWorkspaceChannels] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isDisconnecting, setIsDisconnecting] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Alert rule options
  const [minSeverity, setMinSeverity] = useState<AlertSeverity>('P3');
  const [alertOnOpen, setAlertOnOpen] = useState(true);
  const [alertOnResolve, setAlertOnResolve] = useState(true);

  const slackCallbackStatus = searchParams.get('slack');
  const slackCallbackTeam = searchParams.get('team');
  const slackCallbackChannel = searchParams.get('channel');
  const slackCallbackProjectId = searchParams.get('projectId');
  const slackCallbackError = searchParams.get('slack_error');

  const loadWorkspaceChannels = useCallback(async (targetProjectId: string) => {
    try {
      setIsLoadingWorkspaceChannels(true);
      const res = await api.getSlackWorkspaceChannels(targetProjectId);
      setWorkspaceChannels(res.channels || []);
    } catch (err: any) {
      setWorkspaceChannels([]);
      setFeedback({
        type: 'error',
        text: err?.message || 'Unable to load channels from connected Slack workspace.',
      });
    } finally {
      setIsLoadingWorkspaceChannels(false);
    }
  }, []);

  const loadStatus = useCallback(
    async (targetId?: string) => {
      const idToLoad = targetId || projectId;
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
        setStatus(res);
        setChannels(res.project?.id ? res.channels || [] : []);

        if (res.project?.slackInstallation && res.project.id) {
          await loadWorkspaceChannels(res.project.id);
        } else {
          setWorkspaceChannels([]);
          setSelectedSlackChannelId('');
        }
      } catch (err: any) {
        setFeedback({
          type: 'error',
          text: err?.message || 'Failed to load Slack integration status.',
        });
      } finally {
        setIsLoading(false);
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

      if (slackCallbackStatus === 'webhook_connected') {
        setFeedback({
          type: 'success',
          text: `Connected Slack webhook channel ${slackCallbackChannel || ''} from "${slackCallbackTeam || 'Slack'}". Click "Send Test Alert" to verify.`,
        });
      } else {
        setFeedback({
          type: 'success',
          text: slackCallbackTeam
            ? `Connected Slack workspace "${slackCallbackTeam}"! Pick a channel below to receive alerts.`
            : 'Slack workspace connected! Pick a channel below to receive alerts.',
        });
      }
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
  ]);

  useEffect(() => {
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
    if (
      !confirm(
        'Disconnect this Slack workspace from the project? OAuth-based channel alerts will stop.',
      )
    ) {
      return;
    }

    try {
      setIsDisconnecting(true);
      setFeedback(null);
      await api.disconnectSlack(targetProjectId);
      setSelectedSlackChannelId('');
      setWorkspaceChannels([]);
      setFeedback({
        type: 'success',
        text: 'Slack workspace disconnected.',
      });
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

  const handleAddWorkspaceChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetProjectId = projectId || status?.project?.id;
    if (!targetProjectId || !selectedSlackChannelId) return;

    const chosen = workspaceChannels.find((c) => c.id === selectedSlackChannelId);
    if (!chosen) return;

    try {
      setIsSubmitting(true);
      setFeedback(null);
      await api.createSlackChannel({
        projectId: targetProjectId,
        name: `#${chosen.name}`,
        slackChannelId: chosen.id,
        slackChannelName: chosen.name,
        minSeverity,
        alertOnOpen,
        alertOnResolve,
      });

      setSelectedSlackChannelId('');
      setMinSeverity('P3');
      setAlertOnOpen(true);
      setAlertOnResolve(true);
      setFeedback({
        type: 'success',
        text: `Added #${chosen.name} for incident alerts. Click "Send Test Alert" to verify.`,
      });
      await loadStatus(targetProjectId);
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to add Slack channel.',
      });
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
      setChannels((prev) =>
        prev.map((c) => (c.id === channel.id ? res.channel : c)),
      );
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
      setChannels((prev) =>
        prev.map((c) => (c.id === channel.id ? res.channel : c)),
      );
      if (res.success) {
        setFeedback({
          type: 'success',
          text: `Test alert delivered to "${channel.name}". Check your Slack channel.`,
        });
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

  const handleDeleteChannel = async (channel: NotificationChannelItem) => {
    if (!confirm(`Remove Slack alert channel "${channel.name}" from this project?`)) {
      return;
    }

    try {
      setDeletingId(channel.id);
      setFeedback(null);
      await api.deleteSlackChannel(channel.id);
      setChannels((prev) => prev.filter((c) => c.id !== channel.id));
      setFeedback({
        type: 'success',
        text: `Removed Slack channel "${channel.name}".`,
      });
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
  const selectedWorkspaceChannel = workspaceChannels.find(
    (c) => c.id === selectedSlackChannelId,
  );

  return (
    <Card className="p-6 sm:p-8 border-border bg-card/60 backdrop-blur-sm space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-border/80">
        <div className="flex items-center gap-3.5">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#4A154B] text-white border border-white/10 shadow-md">
            <Hash className="h-6 w-6" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-lg font-bold text-foreground tracking-tight">
                Slack Integration
              </h3>
              <span className="rounded-full bg-purple-500/10 text-purple-400 border border-purple-500/20 px-2 py-0.5 text-[10px] font-semibold uppercase font-mono">
                1-Click App
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Connect your Slack workspace once and route real-time incident alerts &amp; thread replies for{' '}
              <span className="font-semibold text-foreground">
                {status?.project?.name || projectName || 'this project'}
              </span>
              .
            </p>
          </div>
        </div>

        <div>
          {installation ? (
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
              <span>Connected to {installation.teamName}</span>
            </div>
          ) : activeCount > 0 ? (
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-amber-500/15 border border-amber-500/30 text-amber-400">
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
          className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 text-xs ${
            feedback.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
              : 'bg-destructive/10 border-destructive/30 text-destructive'
          }`}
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
          >
            ✕
          </button>
        </div>
      )}

      {/* Workspace Connection State */}
      {isLoading ? (
        <div className="h-28 rounded-xl bg-secondary/40 border border-border/60 animate-pulse" />
      ) : installation ? (
        <div className="space-y-6">
          {/* Connected Workspace Banner */}
          <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-xl bg-secondary/40 border border-border">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#4A154B] text-white font-bold">
                {installation.teamName.slice(0, 2).toUpperCase()}
              </div>
              <div>
                <div className="text-sm font-bold text-foreground">
                  {installation.teamName}
                </div>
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
                onClick={() =>
                  status?.project?.id && loadWorkspaceChannels(status.project.id)
                }
                leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              >
                Refresh Channels
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                isLoading={isDisconnecting}
                onClick={handleDisconnectSlack}
                leftIcon={<Trash2 className="h-3.5 w-3.5 text-destructive" />}
                className="text-destructive hover:bg-destructive/10 hover:border-destructive/30"
              >
                Disconnect
              </Button>
            </div>
          </div>

          {/* Channel Picker Form */}
          <form
            onSubmit={handleAddWorkspaceChannel}
            className="p-5 rounded-xl border border-border bg-background/50 space-y-4"
          >
            <div>
              <h4 className="text-sm font-semibold text-foreground">
                Select Target Slack Channel
              </h4>
              <p className="text-xs text-muted-foreground mt-0.5">
                Choose a channel from <strong>{installation.teamName}</strong> to receive incident alerts and threaded resolution replies.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <div className="flex-1">
                <select
                  value={selectedSlackChannelId}
                  onChange={(e) => setSelectedSlackChannelId(e.target.value)}
                  className="w-full h-10 px-3.5 rounded-lg border border-border bg-card text-foreground text-xs sm:text-sm font-mono focus:outline-hidden focus:ring-2 focus:ring-primary"
                >
                  <option value="">
                    -- Choose a Slack channel ({workspaceChannels.length} available) --
                  </option>
                  {workspaceChannels.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      #{ch.name} {ch.isPrivate ? '(private)' : '(public)'}
                    </option>
                  ))}
                </select>
              </div>

              <Button
                type="submit"
                variant="primary"
                size="md"
                isLoading={isSubmitting}
                disabled={!selectedSlackChannelId}
                leftIcon={<Plus className="h-4 w-4" />}
              >
                Add Alert Channel
              </Button>
            </div>

            {selectedWorkspaceChannel?.isPrivate && !selectedWorkspaceChannel.isMember && (
              <div className="text-[11px] text-amber-400 flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 shrink-0" />
                <span>
                  This is a private channel. Invite the bot in Slack by typing{' '}
                  <code className="font-mono bg-secondary px-1 rounded">/invite @TracePulse</code>{' '}
                  in <strong>#{selectedWorkspaceChannel.name}</strong>.
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-4 text-xs pt-1">
              <label className="inline-flex items-center gap-2 text-muted-foreground">
                <span>Min Severity:</span>
                <select
                  value={minSeverity}
                  onChange={(e) => setMinSeverity(e.target.value as AlertSeverity)}
                  className="h-8 px-2.5 rounded-md border border-border bg-card text-foreground text-xs font-mono"
                >
                  <option value="P3">P3 (All Incidents)</option>
                  <option value="P2">P2 (High &amp; Critical)</option>
                  <option value="P1">P1 (Critical Only)</option>
                </select>
              </label>

              <label className="inline-flex items-center gap-1.5 text-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={alertOnOpen}
                  onChange={(e) => setAlertOnOpen(e.target.checked)}
                  className="rounded border-border"
                />
                <span>Alert on Open</span>
              </label>

              <label className="inline-flex items-center gap-1.5 text-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={alertOnResolve}
                  onChange={(e) => setAlertOnResolve(e.target.checked)}
                  className="rounded border-border"
                />
                <span>Reply in Thread on Resolve</span>
              </label>
            </div>
          </form>
        </div>
      ) : (
        /* NOT CONNECTED: 1-Click Connect with Slack */
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl bg-secondary/30 border border-border/80 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-primary">
                <ShieldCheck className="h-4 w-4" />
                <span>Zero Manual Webhooks</span>
              </div>
              <p className="text-xs text-muted-foreground">
                Authorize your Slack workspace in one click—no Slack App setup or URL copying required.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-secondary/30 border border-border/80 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-purple-400">
                <Hash className="h-4 w-4" />
                <span>Multi-Channel Routing</span>
              </div>
              <p className="text-xs text-muted-foreground">
                Route critical P1 outages to on-call channels and P2/P3 alerts to engineering feeds.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-secondary/30 border border-border/80 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400">
                <Zap className="h-4 w-4" />
                <span>Threaded Resolutions</span>
              </div>
              <p className="text-xs text-muted-foreground">
                Resolution updates reply directly in the original incident thread to keep channels tidy.
              </p>
            </div>
          </div>

          {status?.isOAuthConfigured ? (
            <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 p-5 rounded-xl bg-primary/[0.04] border border-primary/20">
              <div>
                <h4 className="text-sm font-bold text-foreground">
                  Ready to Connect Slack
                </h4>
                <p className="text-xs text-muted-foreground mt-0.5 max-w-xl">
                  Choose full workspace OAuth (channel dropdown &amp; threaded resolutions) or lightweight 1-click channel webhook OAuth for{' '}
                  <span className="font-semibold text-foreground">
                    {status?.project?.name || projectName || 'this project'}
                  </span>
                  .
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
                    className="bg-[#4A154B] hover:bg-[#5c1b5d] text-white border border-white/10 shadow-lg"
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
                1-Click Slack OAuth is not currently enabled on this TracePulse instance. Please contact your platform or workspace administrator to configure the TracePulse Slack App.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Configured Alert Rules List */}
      <div className="space-y-3">
        <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Configured Alert Channels ({channels.length})
        </div>

        {channels.length === 0 ? (
          <div className="p-5 rounded-xl border border-dashed border-border bg-secondary/20 text-center text-xs text-muted-foreground">
            No Slack alert channels configured for this project yet.
          </div>
        ) : (
          <div className="divide-y divide-border/70 rounded-xl border border-border bg-background/40">
            {channels.map((channel) => (
              <div
                key={channel.id}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-sm text-foreground">
                      {channel.name}
                    </span>
                    <span className="rounded bg-purple-500/10 px-1.5 py-0.5 text-[10px] font-mono text-purple-400 border border-purple-500/20">
                      {channel.deliveryMode === 'OAUTH_BOT' ? 'Workspace Bot' : 'Webhook'}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold border ${
                        channel.isEnabled
                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                          : 'bg-secondary text-muted-foreground border-border'
                      }`}
                    >
                      {channel.isEnabled ? 'Enabled' : 'Paused'}
                    </span>
                    <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] font-mono text-foreground border border-border">
                      Min: {channel.minSeverity}
                    </span>
                    {channel.alertOnOpen && (
                      <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-mono text-primary border border-primary/20">
                        On Open
                      </span>
                    )}
                    {channel.alertOnResolve && (
                      <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-mono text-emerald-400 border border-emerald-500/20">
                        On Resolve
                      </span>
                    )}
                  </div>

                  {channel.webhookUrlMasked ? (
                    <div className="text-xs font-mono text-muted-foreground truncate">
                      {channel.webhookUrlMasked}
                    </div>
                  ) : (
                    <div className="text-xs font-mono text-muted-foreground">
                      Channel ID: {channel.slackChannelId}
                    </div>
                  )}

                  <div className="text-[11px] flex items-center gap-3 flex-wrap">
                    {channel.lastTriggeredAt && (
                      <span className="text-muted-foreground">
                        Last sent: {timeAgo(channel.lastTriggeredAt)}
                      </span>
                    )}
                    {channel.lastError && (
                      <span className="text-destructive font-medium">
                        Last error: {channel.lastError}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    isLoading={togglingId === channel.id}
                    onClick={() => handleToggleEnabled(channel)}
                  >
                    {channel.isEnabled ? 'Pause' : 'Enable'}
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    isLoading={testingId === channel.id}
                    onClick={() => handleTestChannel(channel)}
                    leftIcon={<Send className="h-3.5 w-3.5 text-primary" />}
                  >
                    Send Test Alert
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    isLoading={deletingId === channel.id}
                    onClick={() => handleDeleteChannel(channel)}
                    leftIcon={<Trash2 className="h-3.5 w-3.5 text-destructive" />}
                    className="text-destructive hover:bg-destructive/10 hover:border-destructive/30"
                  >
                    Remove
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}
