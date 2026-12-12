'use client';

import React from 'react';
import { RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import type { DeployConnectionView } from '@/lib/types';
import { timeAgo } from '@/lib/utils';
import { Button } from '@/components/ui/Button';

export interface DeployConnectionsListProps {
  projectName: string;
  connections: DeployConnectionView[];
  busyId: string | null;
  onSimulateTest: (conn: DeployConnectionView) => void;
  onSync: (conn: DeployConnectionView) => void;
  onRequestDelete: (conn: DeployConnectionView) => void;
}

export function DeployConnectionsList({
  projectName,
  connections,
  busyId,
  onSimulateTest,
  onSync,
  onRequestDelete,
}: DeployConnectionsListProps) {
  if (connections.length === 0) {
    return (
      <div className="p-6 rounded-xl border border-dashed border-border bg-secondary/20 text-center text-xs text-muted-foreground">
        No Vercel projects, Render services, or CI/CD webhooks linked to{' '}
        <strong className="text-foreground">{projectName}</strong> yet. Connect a provider to start
        tracking releases.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        Active Linked Services for {projectName}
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
                <span className="text-sm font-bold text-foreground truncate">
                  {conn.displayName}
                </span>
                {conn.externalServiceId && (
                  <span className="text-[11px] font-mono text-muted-foreground truncate">
                    ({conn.externalServiceId})
                  </span>
                )}
              </div>
              <div className="text-[11px] text-muted-foreground flex flex-wrap items-center gap-2">
                {conn.lastSyncedAt && <span>Last synced {timeAgo(conn.lastSyncedAt)}</span>}
                {conn.lastWebhookAt && <span>• Last webhook {timeAgo(conn.lastWebhookAt)}</span>}
                {conn.lastError && <span className="text-destructive">• {conn.lastError}</span>}
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap shrink-0">
              <Button
                type="button"
                variant="outline"
                size="xs"
                isLoading={busyId === `test-${conn.id}`}
                onClick={() => onSimulateTest(conn)}
                leftIcon={<Sparkles className="h-3 w-3 text-amber-600 dark:text-amber-400" />}
              >
                Simulate Deploy
              </Button>

              {conn.provider !== 'CUSTOM' && conn.hasApiToken && (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  isLoading={busyId === `sync-${conn.id}`}
                  onClick={() => onSync(conn)}
                  leftIcon={<RefreshCw className="h-3 w-3 text-primary" />}
                >
                  Sync Now
                </Button>
              )}

              <Button
                type="button"
                variant="outline"
                size="xs"
                isLoading={busyId === `delete-${conn.id}`}
                onClick={() => onRequestDelete(conn)}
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
  );
}
