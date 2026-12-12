'use client';

import React, { useState } from 'react';
import {
  ExternalLink,
  Key,
  Plus,
  RefreshCw,
  Server,
  Trash2,
} from 'lucide-react';
import type {
  DiscoveredRenderService,
  RenderInstallationSummary,
} from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';

export interface RenderConnectionPanelProps {
  projectId?: string;
  installation?: RenderInstallationSummary | null;
  services: DiscoveredRenderService[];
  isLoadingServices: boolean;
  busyId: string | null;
  onConnectAccount: (apiKey: string) => Promise<boolean>;
  onRefreshServices: () => void;
  onLinkService: (serviceId: string, serviceName: string) => Promise<boolean>;
  onRequestDisconnect: () => void;
}

export function RenderConnectionPanel({
  projectId,
  installation,
  services,
  isLoadingServices,
  busyId,
  onConnectAccount,
  onRefreshServices,
  onLinkService,
  onRequestDisconnect,
}: RenderConnectionPanelProps) {
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [selectedServiceId, setSelectedServiceId] = useState('');

  const handleConnectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiKeyInput.trim()) return;
    const ok = await onConnectAccount(apiKeyInput.trim());
    if (ok) setApiKeyInput('');
  };

  const handleLinkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const chosen = services.find((s) => s.id === selectedServiceId);
    if (!chosen) return;
    const ok = await onLinkService(chosen.id, chosen.name);
    if (ok) setSelectedServiceId('');
  };

  return (
    <div className="p-5 rounded-xl border border-border bg-background/50 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border/70">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-700 dark:text-indigo-400 shrink-0">
            <Server className="h-4 w-4" />
          </div>
          <div>
            <div className="text-sm font-bold text-foreground flex items-center gap-2 flex-wrap">
              <span>Render Backend Services</span>
              <span className="rounded-full bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 border border-indigo-500/20 px-2 py-0.5 text-[10px] font-mono font-semibold uppercase">
                Auto-Discover
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              Authorize your Render workspace once and pick your backend service from a dropdown.
            </p>
          </div>
        </div>

        {installation ? (
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-400">
            <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
            <span>Connected: {installation.accountName}</span>
          </div>
        ) : (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-secondary border border-border text-muted-foreground">
            Not Connected
          </span>
        )}
      </div>

      {installation ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-secondary/40 border border-border">
            <div className="text-xs">
              <div className="font-bold text-foreground">{installation.accountName}</div>
              <div className="text-muted-foreground font-mono text-[11px]">
                Encrypted workspace key active • Auto-syncing every 60s
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="xs"
                variant="outline"
                isLoading={isLoadingServices}
                onClick={onRefreshServices}
                leftIcon={<RefreshCw className="h-3 w-3" />}
              >
                Refresh Services
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                isLoading={busyId === 'disconnect-render'}
                onClick={onRequestDisconnect}
                className="text-destructive hover:bg-destructive/10 hover:border-destructive/30"
                leftIcon={<Trash2 className="h-3 w-3" />}
              >
                Disconnect
              </Button>
            </div>
          </div>

          <form
            onSubmit={handleLinkSubmit}
            className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3"
          >
            <Select
              aria-label="Select Render service"
              wrapperClassName="w-full sm:flex-1"
              className="h-10 font-mono text-xs sm:text-sm"
              value={selectedServiceId}
              onChange={(e) => setSelectedServiceId(e.target.value)}
            >
              <option value="">
                -- Choose a Render service ({services.length} available) --
              </option>
              {services.map((rs) => (
                <option key={rs.id} value={rs.id}>
                  {rs.name}
                  {rs.type ? ` (${rs.type})` : ''}
                  {rs.branch ? ` • ${rs.branch}` : ''}
                </option>
              ))}
            </Select>

            <Button
              type="submit"
              variant="primary"
              size="md"
              isLoading={busyId === 'link-render'}
              disabled={!selectedServiceId}
              leftIcon={<Plus className="h-4 w-4" />}
            >
              Link &amp; Sync Service
            </Button>
          </form>
        </div>
      ) : (
        <form
          onSubmit={handleConnectSubmit}
          className="p-4 rounded-xl bg-secondary/30 border border-border/80 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-muted-foreground">
              Render does not offer third-party OAuth yet — paste your Render API key once and
              TracePulse will auto-discover all your services into a dropdown.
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
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              placeholder="Paste Render API Key (rnd_...)"
              required
              className="w-full sm:flex-1 h-9 px-3 rounded-lg border border-border bg-background text-xs font-mono text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
            />
            <Button
              type="submit"
              size="sm"
              variant="primary"
              isLoading={busyId === 'connect-render'}
              disabled={!apiKeyInput.trim() || !projectId}
              leftIcon={<Key className="h-3.5 w-3.5" />}
            >
              Connect &amp; Discover Services
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
