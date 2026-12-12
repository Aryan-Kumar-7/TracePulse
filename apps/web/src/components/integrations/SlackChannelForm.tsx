'use client';

import React, { useState } from 'react';
import { Lock, Plus } from 'lucide-react';
import type {
  AlertSeverity,
  SlackWorkspaceChannel,
} from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/checkbox';
import { Select } from '@/components/ui/Select';

export interface SlackChannelFormProps {
  teamName: string;
  workspaceChannels: SlackWorkspaceChannel[];
  isSubmitting: boolean;
  onSubmit: (payload: {
    channelId: string;
    channelName: string;
    minSeverity: AlertSeverity;
    alertOnOpen: boolean;
    alertOnResolve: boolean;
  }) => Promise<boolean>;
}

export function SlackChannelForm({
  teamName,
  workspaceChannels,
  isSubmitting,
  onSubmit,
}: SlackChannelFormProps) {
  const [selectedSlackChannelId, setSelectedSlackChannelId] = useState('');
  const [minSeverity, setMinSeverity] = useState<AlertSeverity>('P3');
  const [alertOnOpen, setAlertOnOpen] = useState(true);
  const [alertOnResolve, setAlertOnResolve] = useState(true);

  const selectedWorkspaceChannel = workspaceChannels.find(
    (c) => c.id === selectedSlackChannelId,
  );

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWorkspaceChannel) return;

    const ok = await onSubmit({
      channelId: selectedWorkspaceChannel.id,
      channelName: selectedWorkspaceChannel.name,
      minSeverity,
      alertOnOpen,
      alertOnResolve,
    });

    if (ok) {
      setSelectedSlackChannelId('');
      setMinSeverity('P3');
      setAlertOnOpen(true);
      setAlertOnResolve(true);
    }
  };

  return (
    <form
      onSubmit={handleFormSubmit}
      className="p-5 rounded-xl border border-border bg-background/50 space-y-4"
    >
      <div>
        <h4 className="text-sm font-semibold text-foreground">
          Select Target Slack Channel
        </h4>
        <p className="text-xs text-muted-foreground mt-0.5">
          Choose a channel from <strong>{teamName}</strong> to receive incident alerts and
          threaded resolution replies.
        </p>
      </div>

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
        <div className="w-full sm:flex-1">
          <Select
            aria-label="Select Slack channel"
            wrapperClassName="w-full"
            className="h-10 font-mono text-xs sm:text-sm"
            value={selectedSlackChannelId}
            onChange={(e) => setSelectedSlackChannelId(e.target.value)}
          >
            <option value="">
              -- Choose a Slack channel ({workspaceChannels.length} available) --
            </option>
            {workspaceChannels.map((ch) => (
              <option key={ch.id} value={ch.id}>
                #{ch.name} {ch.isPrivate ? '(private)' : '(public)'}
              </option>
            ))}
          </Select>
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
        <div className="text-[11px] text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
          <Lock className="h-3.5 w-3.5 shrink-0" />
          <span>
            This is a private channel. Invite the bot in Slack by typing{' '}
            <code className="font-mono bg-secondary px-1 rounded">/invite @TracePulse</code> in{' '}
            <strong>#{selectedWorkspaceChannel.name}</strong>.
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-4 text-xs pt-1">
        <label className="inline-flex items-center gap-2 text-muted-foreground">
          <span>Min Severity:</span>
          <Select
            className="h-8 font-mono"
            value={minSeverity}
            onChange={(e) => setMinSeverity(e.target.value as AlertSeverity)}
          >
            <option value="P3">P3 (All Incidents)</option>
            <option value="P2">P2 (High &amp; Critical)</option>
            <option value="P1">P1 (Critical Only)</option>
          </Select>
        </label>

        <label className="inline-flex items-center gap-2 text-foreground cursor-pointer select-none">
          <Checkbox
            checked={alertOnOpen}
            onCheckedChange={(checked) => setAlertOnOpen(checked === true)}
          />
          <span>Alert on Open</span>
        </label>

        <label className="inline-flex items-center gap-2 text-foreground cursor-pointer select-none">
          <Checkbox
            checked={alertOnResolve}
            onCheckedChange={(checked) => setAlertOnResolve(checked === true)}
          />
          <span>Reply in Thread on Resolve</span>
        </label>
      </div>
    </form>
  );
}
