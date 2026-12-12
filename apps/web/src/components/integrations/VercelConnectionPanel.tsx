'use client';

import React, { useState } from 'react';
import {
  ExternalLink,
  Key,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Zap,
} from 'lucide-react';
import type {
  DiscoveredVercelProject,
  VercelInstallationSummary,
} from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';

export interface VercelConnectionPanelProps {
  projectId?: string;
  projectName: string;
  installation?: VercelInstallationSummary | null;
  isOAuthConfigured?: boolean;
  projects: DiscoveredVercelProject[];
  isLoadingProjects: boolean;
  isConnectingOAuth: boolean;
  busyId: string | null;
  onConnectOAuth: () => void;
  onConnectToken: (token: string) => Promise<boolean>;
  onRefreshProjects: () => void;
  onLinkProject: (vercelProjectId: string, vercelProjectName: string) => Promise<boolean>;
  onRequestDisconnect: () => void;
}

export function VercelConnectionPanel({
  projectId,
  projectName,
  installation,
  isOAuthConfigured,
  projects,
  isLoadingProjects,
  isConnectingOAuth,
  busyId,
  onConnectOAuth,
  onConnectToken,
  onRefreshProjects,
  onLinkProject,
  onRequestDisconnect,
}: VercelConnectionPanelProps) {
  const [tokenInput, setTokenInput] = useState('');
  const [selectedProjectId, setSelectedProjectId] = useState('');

  const handleTokenSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tokenInput.trim()) return;
    const ok = await onConnectToken(tokenInput.trim());
    if (ok) setTokenInput('');
  };

  const handleLinkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const chosen = projects.find((p) => p.id === selectedProjectId);
    if (!chosen) return;
    const ok = await onLinkProject(chosen.id, chosen.name);
    if (ok) setSelectedProjectId('');
  };

  return (
    <div className="p-5 rounded-xl border border-border bg-background/50 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border/70">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 font-bold text-sm shadow-sm shrink-0">
            ▲
          </div>
          <div>
            <div className="text-sm font-bold text-foreground flex items-center gap-2 flex-wrap">
              <span>Vercel Frontend &amp; Edge</span>
              <span className="rounded-full bg-blue-500/10 text-blue-700 dark:text-blue-400 border border-blue-500/20 px-2 py-0.5 text-[10px] font-mono font-semibold uppercase">
                OAuth App
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              Authorize Vercel once and select your frontend project from a dropdown.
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
                Config ID: {installation.configurationId}
                {installation.teamId ? ` • Team: ${installation.teamId}` : ''}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="xs"
                variant="outline"
                isLoading={isLoadingProjects}
                onClick={onRefreshProjects}
                leftIcon={<RefreshCw className="h-3 w-3" />}
              >
                Refresh Projects
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                isLoading={busyId === 'disconnect-vercel'}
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
              aria-label="Select Vercel project"
              wrapperClassName="w-full sm:flex-1"
              className="h-10 font-mono text-xs sm:text-sm"
              value={selectedProjectId}
              onChange={(e) => setSelectedProjectId(e.target.value)}
            >
              <option value="">
                -- Choose a Vercel project ({projects.length} available) --
              </option>
              {projects.map((vp) => (
                <option key={vp.id} value={vp.id}>
                  {vp.name}
                  {vp.framework ? ` (${vp.framework})` : ''}
                </option>
              ))}
            </Select>

            <Button
              type="submit"
              variant="primary"
              size="md"
              isLoading={busyId === 'link-vercel'}
              disabled={!selectedProjectId}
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
                No copying <code className="font-mono text-foreground">prj_...</code> project IDs
                or configuring webhook headers manually.
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-secondary/30 border border-border/80 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-purple-700 dark:text-purple-400">
                <Lock className="h-3.5 w-3.5" />
                <span>Per-Project Isolated</span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Each user &amp; project authorizes its own Vercel account with AES-256-GCM
                encryption.
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-secondary/30 border border-border/80 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                <Zap className="h-3.5 w-3.5" />
                <span>Auto 60s Sync</span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Works on free Hobby &amp; Pro Vercel tiers with automatic deployment correlation.
              </p>
            </div>
          </div>

          {isOAuthConfigured ? (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4 p-4 rounded-xl bg-primary/[0.04] border border-primary/20">
              <div>
                <h4 className="text-sm font-bold text-foreground">Ready to Connect Vercel</h4>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Click to authorize Vercel in 1 click and select your projects for{' '}
                  <span className="font-semibold text-foreground">{projectName}</span>.
                </p>
              </div>
              <Button
                type="button"
                isLoading={isConnectingOAuth}
                disabled={!projectId}
                onClick={onConnectOAuth}
                className="bg-zinc-900 hover:bg-zinc-800 text-white dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 border border-border shadow-md"
                leftIcon={<span className="font-bold">▲</span>}
                rightIcon={<ExternalLink className="h-3.5 w-3.5 opacity-70" />}
              >
                Connect with Vercel
              </Button>
            </div>
          ) : (
            <form
              onSubmit={handleTokenSubmit}
              className="p-4 rounded-xl bg-secondary/30 border border-border/80 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-muted-foreground">
                  Paste a Vercel personal access token once and TracePulse will auto-discover all
                  your Vercel projects into a dropdown (with automatic 60s sync).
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
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder="Paste Vercel Access Token..."
                  required
                  className="w-full sm:flex-1 h-9 px-3 rounded-lg border border-border bg-background text-xs font-mono text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                />
                <Button
                  type="submit"
                  size="sm"
                  variant="primary"
                  isLoading={busyId === 'connect-vercel-token'}
                  disabled={!tokenInput.trim() || !projectId}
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
  );
}
