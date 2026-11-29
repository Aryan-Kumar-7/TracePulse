'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ExternalLink,
  GitBranch,
  Github,
  Key,
  Layers,
  Lock,
  RefreshCw,
  Settings,
  Shield,
  ShieldCheck,
  Trash2,
  Zap,
} from 'lucide-react';
import { Navbar } from '@/components/layout/Navbar';
import { api } from '@/lib/api';
import type { GithubIntegrationStatus, GithubRepository } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/card';

function IntegrationsContent() {
  const searchParams = useSearchParams();
  const router = useRouter();

  const [status, setStatus] = useState<GithubIntegrationStatus | null>(null);
  const [repositories, setRepositories] = useState<GithubRepository[]>([]);
  const [selectedRepo, setSelectedRepo] = useState<string>('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSavingRepo, setIsSavingRepo] = useState(false);
  const [isDisconnecting, setIsDisconnecting] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const installationIdParam = searchParams.get('installation_id');

  const loadStatus = async () => {
    try {
      setIsLoading(true);
      const res = await api.getGithubIntegrationStatus();
      setStatus(res);

      if (res.project?.githubRepoOwner && res.project?.githubRepoName) {
        setSelectedRepo(`${res.project.githubRepoOwner}/${res.project.githubRepoName}`);
      }

      if (res.project?.githubInstallation?.installationId) {
        const reposRes = await api.getGithubRepositories(
          res.project.githubInstallation.installationId,
          res.project.id,
        );
        setRepositories(reposRes.repositories || []);
      }
    } catch (err: any) {
      setMessage({ type: 'error', text: err?.message || 'Failed to load GitHub status.' });
    } finally {
      setIsLoading(false);
    }
  };

  // If user just completed the GitHub App install flow on GitHub, finalize it
  useEffect(() => {
    if (installationIdParam) {
      const finalizeInstall = async () => {
        try {
          setIsLoading(true);
          const res = await api.installGithubApp(Number(installationIdParam));
          setMessage({
            type: 'success',
            text: `Successfully connected GitHub App for @${res.installation.accountLogin}!`,
          });
          // Remove query params from URL cleanly
          router.replace('/settings/integrations');
          await loadStatus();
        } catch (err: any) {
          setMessage({
            type: 'error',
            text: err?.message || 'Failed to complete GitHub App installation.',
          });
        } finally {
          setIsLoading(false);
        }
      };
      finalizeInstall();
    } else {
      loadStatus();
    }
  }, [installationIdParam]);

  const handleLinkRepo = async () => {
    if (!selectedRepo || !status?.project?.id) return;
    const [owner, name] = selectedRepo.split('/');
    if (!owner || !name) return;

    try {
      setIsSavingRepo(true);
      setMessage(null);
      await api.linkGithubRepository(status.project.id, owner, name);
      setMessage({
        type: 'success',
        text: `Linked repository ${selectedRepo} to project "${status.project.name}".`,
      });
      await loadStatus();
    } catch (err: any) {
      setMessage({ type: 'error', text: err?.message || 'Failed to link repository.' });
    } finally {
      setIsSavingRepo(false);
    }
  };

  const handleDisconnect = async () => {
    if (!status?.project?.id) return;
    if (!confirm('Are you sure you want to disconnect GitHub from this project?')) return;

    try {
      setIsDisconnecting(true);
      setMessage(null);
      await api.disconnectGithub(status.project.id);
      setMessage({ type: 'success', text: 'GitHub disconnected successfully.' });
      await loadStatus();
    } catch (err: any) {
      setMessage({ type: 'error', text: err?.message || 'Failed to disconnect.' });
    } finally {
      setIsDisconnecting(false);
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col font-sans">
      <Navbar activeTab="integrations" />

      <main className="flex-1 max-w-5xl w-full mx-auto p-4 sm:p-6 lg:p-8 space-y-8">
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-border/80">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground">
                Ecosystem Integrations
              </h1>
              <span className="rounded-full bg-primary/10 border border-primary/20 px-2.5 py-0.5 text-xs font-semibold text-primary">
                v2.0
              </span>
            </div>
            <p className="text-sm text-muted-foreground mt-1 max-w-2xl">
              Connect TracePulse directly to your GitHub organizations and repositories for autonomous
              incident post-mortems, 1-click issue triage, and suspect commit correlation.
            </p>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={loadStatus}
            isLoading={isLoading}
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
          >
            Refresh Status
          </Button>
        </div>

        {/* Status Toast */}
        {message && (
          <div
            className={`p-4 rounded-xl border flex items-center justify-between gap-3 text-xs sm:text-sm ${
              message.type === 'success'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                : 'bg-destructive/10 border-destructive/30 text-destructive'
            }`}
          >
            <div className="flex items-center gap-2">
              {message.type === 'success' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0" />
              )}
              <span>{message.text}</span>
            </div>
            <button
              onClick={() => setMessage(null)}
              className="text-xs opacity-70 hover:opacity-100"
            >
              ✕
            </button>
          </div>
        )}

        {/* GitHub 1-Click App Integration Card */}
        <Card className="p-6 sm:p-8 border-border bg-card/60 backdrop-blur-sm space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-border/80">
            <div className="flex items-center gap-3.5">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#24292e] text-white border border-white/10 shadow-md">
                <Github className="h-6 w-6" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-lg font-bold text-foreground tracking-tight">
                    GitHub Integration
                  </h3>
                  <span className="rounded-full bg-blue-500/10 text-blue-400 border border-blue-500/20 px-2 py-0.5 text-[10px] font-semibold uppercase font-mono">
                    1-Click App
                  </span>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  The Sentry / Vercel installation model: zero personal tokens, zero manual key rotation.
                </p>
              </div>
            </div>

            {/* Connection Status Pill */}
            <div>
              {status?.project?.githubInstallation ? (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">
                  <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                  <span>Connected via GitHub App</span>
                </div>
              ) : status?.isPatConfigured ? (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-amber-500/15 border border-amber-500/30 text-amber-400">
                  <Key className="h-3 w-3" />
                  <span>Personal Token (PAT) Active</span>
                </div>
              ) : (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-secondary border border-border text-muted-foreground">
                  <span>Not Connected</span>
                </div>
              )}
            </div>
          </div>

          {/* ACTIVE STATE: Connected to GitHub App */}
          {status?.project?.githubInstallation ? (
            <div className="space-y-6">
              {/* Account / Installation Banner */}
              <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-xl bg-secondary/40 border border-border">
                <div className="flex items-center gap-3">
                  {status.project.githubInstallation.accountAvatar ? (
                    <img
                      src={status.project.githubInstallation.accountAvatar}
                      alt={status.project.githubInstallation.accountLogin}
                      className="h-10 w-10 rounded-full border border-border"
                    />
                  ) : (
                    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/20 text-primary font-bold">
                      {status.project.githubInstallation.accountLogin.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div>
                    <div className="text-sm font-bold text-foreground">
                      @{status.project.githubInstallation.accountLogin}
                    </div>
                    <div className="text-xs text-muted-foreground font-mono">
                      {status.project.githubInstallation.accountType} • Installation ID:{' '}
                      {status.project.githubInstallation.installationId}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <a
                    href={`https://github.com/settings/installations/${status.project.githubInstallation.installationId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                  >
                    <span>Manage Repos on GitHub</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>

              {/* Repository Selector Section */}
              <div className="p-5 rounded-xl border border-border bg-background/50 space-y-4">
                <div>
                  <h4 className="text-sm font-semibold text-foreground">
                    Target Repository for "{status.project.name}"
                  </h4>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Select which GitHub repository this TracePulse project should route automated issues and suspect commits to.
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                  <div className="flex-1">
                    <select
                      value={selectedRepo}
                      onChange={(e) => setSelectedRepo(e.target.value)}
                      className="w-full h-10 px-3.5 rounded-lg border border-border bg-card text-foreground text-xs sm:text-sm font-mono focus:outline-hidden focus:ring-2 focus:ring-primary focus:border-transparent transition-all"
                    >
                      <option value="">-- Choose a granted repository ({repositories.length} available) --</option>
                      {repositories.map((repo) => (
                        <option key={repo.id} value={repo.fullName}>
                          {repo.fullName} {repo.private ? '(private)' : '(public)'}
                        </option>
                      ))}
                    </select>
                  </div>

                  <Button
                    variant="primary"
                    size="md"
                    isLoading={isSavingRepo}
                    disabled={!selectedRepo}
                    onClick={handleLinkRepo}
                    leftIcon={<Check className="h-4 w-4" />}
                  >
                    Save Linked Repo
                  </Button>
                </div>

                {status.project.githubRepoOwner && status.project.githubRepoName && (
                  <div className="flex items-center gap-2 pt-2 text-xs text-muted-foreground">
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                    <span>Currently linked to:</span>
                    <a
                      href={`https://github.com/${status.project.githubRepoOwner}/${status.project.githubRepoName}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-mono font-bold text-foreground hover:text-primary transition-colors inline-flex items-center gap-1"
                    >
                      <span>
                        {status.project.githubRepoOwner}/{status.project.githubRepoName}
                      </span>
                      <ArrowUpRight className="h-3 w-3" />
                    </a>
                  </div>
                )}
              </div>

              {/* Disconnect Action */}
              <div className="flex justify-end pt-2">
                <Button
                  variant="outline"
                  size="sm"
                  isLoading={isDisconnecting}
                  onClick={handleDisconnect}
                  leftIcon={<Trash2 className="h-3.5 w-3.5 text-destructive" />}
                  className="text-destructive hover:bg-destructive/10 hover:border-destructive/30"
                >
                  Disconnect GitHub App
                </Button>
              </div>
            </div>
          ) : status?.isAppConfigured && status.installUrl ? (
            /* READY STATE: App Configured, ready to connect */
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="p-4 rounded-xl bg-secondary/30 border border-border/80 space-y-1.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-primary">
                    <ShieldCheck className="h-4 w-4" />
                    <span>Zero Manual Tokens</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    No Personal Access Tokens to generate, copy, paste, or rotate across team members.
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-secondary/30 border border-border/80 space-y-1.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-purple-400">
                    <Lock className="h-4 w-4" />
                    <span>Granular Repo Scope</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Select only the specific repositories you want TracePulse to monitor and post to.
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-secondary/30 border border-border/80 space-y-1.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400">
                    <Zap className="h-4 w-4" />
                    <span>Autonomous Triage</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    1-click incident issue creation and suspect commit correlation right from the dashboard.
                  </p>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-center justify-between gap-4 p-5 rounded-xl bg-primary/[0.04] border border-primary/20">
                <div>
                  <h4 className="text-sm font-bold text-foreground">
                    Ready to Connect GitHub
                  </h4>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Click the button to open GitHub, select your repositories, and authorize TracePulse.
                  </p>
                </div>

                <a
                  href={status.installUrl}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold bg-[#24292e] hover:bg-[#2f363d] text-white border border-white/10 shadow-lg hover:shadow-xl transition-all select-none"
                >
                  <Github className="h-4 w-4" />
                  <span>Connect with GitHub</span>
                  <ExternalLink className="h-3.5 w-3.5 opacity-70" />
                </a>
              </div>
            </div>
          ) : (
            /* UNCONFIGURED APP STATE: Instructions for Host/Admin */
            <div className="space-y-6">
              <div className="p-5 rounded-xl bg-secondary/40 border border-border space-y-4 text-xs">
                <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <Settings className="h-4 w-4 text-primary" />
                  <span>How to Register Your TracePulse GitHub App</span>
                </div>
                <p className="text-muted-foreground leading-relaxed">
                  To enable 1-Click repository authorization without manual tokens, create a free GitHub App in your GitHub organization or account in 2 minutes:
                </p>

                <ol className="list-decimal list-inside space-y-2 text-muted-foreground">
                  <li>
                    Go to{' '}
                    <a
                      href="https://github.com/settings/apps/new"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary font-medium hover:underline inline-flex items-center gap-0.5"
                    >
                      <span>github.com/settings/apps/new</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </li>
                  <li>
                    Set <strong>GitHub App name</strong> (e.g. <code className="bg-card px-1 py-0.5 rounded">TracePulse APM - YourOrg</code>) and Homepage URL.
                  </li>
                  <li>
                    Set <strong>Callback URL</strong> to:{' '}
                    <code className="bg-card px-1.5 py-0.5 rounded text-foreground font-mono">
                      http://localhost:3000/settings/integrations
                    </code>
                  </li>
                  <li>
                    Under <strong>Repository Permissions</strong>, set:
                    <ul className="list-disc list-inside ml-4 mt-1 space-y-0.5">
                      <li>
                        <strong>Issues:</strong> Read &amp; Write
                      </li>
                      <li>
                        <strong>Metadata:</strong> Read-only (default)
                      </li>
                    </ul>
                  </li>
                  <li>
                    Click <strong>Create GitHub App</strong>, generate a <strong>Private Key (.pem)</strong>, and add to your <code className="bg-card px-1 py-0.5 rounded">.env</code>:
                    <pre className="mt-2 p-3 rounded-lg bg-card border border-border text-foreground font-mono text-[11px] overflow-x-auto">
{`GITHUB_APP_ID=123456
GITHUB_APP_SLUG=your-app-slug
GITHUB_APP_PRIVATE_KEY="-----BEGIN RSA PRIVATE KEY-----\\n...\\n-----END RSA PRIVATE KEY-----"`}
                    </pre>
                  </li>
                </ol>

                {status?.isPatConfigured && (
                  <div className="pt-2 border-t border-border/80 flex items-center gap-2 text-emerald-400">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>
                      Fallback Active: Server has a static <code className="bg-card px-1 py-0.5 rounded font-mono">GITHUB_TOKEN</code> configured. 1-click issue creation will continue to work seamlessly!
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}
        </Card>
      </main>
    </div>
  );
}

export default function IntegrationsPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-background flex items-center justify-center text-xs text-muted-foreground">Loading integrations...</div>}>
      <IntegrationsContent />
    </Suspense>
  );
}
