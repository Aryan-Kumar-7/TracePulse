'use client';

import React from 'react';
import { Send, Trash2 } from 'lucide-react';
import type { NotificationChannelItem } from '@/lib/types';
import { cn, timeAgo } from '@/lib/utils';
import { Button } from '@/components/ui/Button';

export interface SlackChannelsListProps {
  channels: NotificationChannelItem[];
  togglingId: string | null;
  testingId: string | null;
  deletingId: string | null;
  onToggleEnabled: (channel: NotificationChannelItem) => void;
  onTestChannel: (channel: NotificationChannelItem) => void;
  onRequestDelete: (channel: NotificationChannelItem) => void;
}

export function SlackChannelsList({
  channels,
  togglingId,
  testingId,
  deletingId,
  onToggleEnabled,
  onTestChannel,
  onRequestDelete,
}: SlackChannelsListProps) {
  return (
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
                  <span className="font-semibold text-sm text-foreground">{channel.name}</span>
                  <span className="rounded bg-purple-500/10 px-1.5 py-0.5 text-[10px] font-mono text-purple-700 dark:text-purple-400 border border-purple-500/20">
                    {channel.deliveryMode === 'OAUTH_BOT' ? 'Workspace Bot' : 'Webhook'}
                  </span>
                  <span
                    className={cn(
                      'rounded-full px-2 py-0.5 text-[10px] font-semibold border',
                      channel.isEnabled
                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                        : 'bg-secondary text-muted-foreground border-border',
                    )}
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
                    <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-mono text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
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
                  onClick={() => onToggleEnabled(channel)}
                >
                  {channel.isEnabled ? 'Pause' : 'Enable'}
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  isLoading={testingId === channel.id}
                  onClick={() => onTestChannel(channel)}
                  leftIcon={<Send className="h-3.5 w-3.5 text-primary" />}
                >
                  Send Test Alert
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  isLoading={deletingId === channel.id}
                  onClick={() => onRequestDelete(channel)}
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
  );
}
