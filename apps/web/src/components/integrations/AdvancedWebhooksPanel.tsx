'use client';

import React, { useState } from 'react';
import { Check, Copy, Eye, EyeOff, Plus, RotateCw, Webhook } from 'lucide-react';
import type { DeployConnectionView, DeployProvider } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';

export interface AdvancedWebhooksPanelProps {
  projectId?: string;
  connections: DeployConnectionView[];
  revealedSecrets: Record<string, string>;
  copiedKey: string | null;
  busyId: string | null;
  onCreateWebhook: (provider: DeployProvider, displayName: string) => Promise<boolean>;
  onToggleSecret: (connId: string) => void;
  onRequestRotateSecret: (conn: DeployConnectionView) => void;
  onCopy: (value: string, key: string) => void;
}

export function AdvancedWebhooksPanel({
  projectId,
  connections,
  revealedSecrets,
  copiedKey,
  busyId,
  onCreateWebhook,
  onToggleSecret,
  onRequestRotateSecret,
  onCopy,
}: AdvancedWebhooksPanelProps) {
  const [customProvider, setCustomProvider] = useState<DeployProvider>('CUSTOM');
  const [customName, setCustomName] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customName.trim()) return;
    const ok = await onCreateWebhook(customProvider, customName.trim());
    if (ok) setCustomName('');
  };

  return (
    <div className="space-y-4 p-4 rounded-xl border border-border bg-secondary/20">
      <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
        <Webhook className="h-3.5 w-3.5 text-primary" />
        <span>Generate Manual Signed Webhook Endpoint</span>
      </div>

      <form
        onSubmit={handleSubmit}
        className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
      >
        <Select
          aria-label="Webhook provider"
          wrapperClassName="w-full sm:w-44"
          className="h-9 bg-background font-mono"
          value={customProvider}
          onChange={(e) => setCustomProvider(e.target.value as DeployProvider)}
        >
          <option value="VERCEL">VERCEL Webhook</option>
          <option value="RENDER">RENDER Webhook</option>
          <option value="CUSTOM">CUSTOM CI/CD</option>
        </Select>
        <input
          type="text"
          value={customName}
          onChange={(e) => setCustomName(e.target.value)}
          placeholder="Service name (e.g. github-actions-api)"
          required
          className="w-full sm:flex-1 h-9 px-3 rounded-lg border border-border bg-background text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
        />
        <Button
          type="submit"
          size="sm"
          variant="outline"
          isLoading={busyId === 'create-advanced'}
          disabled={!customName.trim() || !projectId}
          leftIcon={<Plus className="h-3.5 w-3.5" />}
        >
          Generate Webhook
        </Button>
      </form>

      {connections.length === 0 ? (
        <div className="p-4 rounded-lg border border-dashed border-border bg-background/40 text-center text-xs text-muted-foreground">
          No webhook endpoints generated yet. Create one above to receive signed CI/CD deployment
          events.
        </div>
      ) : (
        <div className="space-y-2.5">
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
                    onClick={() => onCopy(conn.webhookUrl, `url-${conn.id}`)}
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
                    <span className="text-foreground break-all">
                      Secret: {secretValue || '••••••••••••••••••••••••'}
                    </span>
                    <div className="flex items-center gap-3 shrink-0">
                      <button
                        type="button"
                        onClick={() => onToggleSecret(conn.id)}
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
                        onClick={() => onRequestRotateSecret(conn)}
                        className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 hover:underline"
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
  );
}
