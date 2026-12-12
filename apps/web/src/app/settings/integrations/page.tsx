'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ExternalLink,
  GitBranch,
  GitCommit,
  Github,
  Info,
  Key,
  Lock,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Zap,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { timeAgo } from '@/lib/utils';
import type {
  GithubCommitItem,
  GithubIntegrationStatus,
  GithubRepository,
} from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/card';
import { SlackIntegrationCard } from '@/components/integrations/SlackIntegrationCard';
import { CloudDeploymentsCard } from '@/components/integrations/CloudDeploymentsCard';

function IntegrationsContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { activeProject, projects, setActiveProject, isLoading: authLoading } = useAuth();

  const [status, setStatus] = useState<GithubIntegrationStatus | null>(null);
  const [repositories, setRepositories] = useState<GithubRepository[]>([]);
  const [selectedRepo, setSelectedRepo] = useState<string>('');
  const [commits, setCommits] = useState<GithubCommitItem[]>([]);
  const [commitsBranch, setCommitsBranch] = useState<string>('main');
  const [commitsMessage, setCommitsMessage] = useState<string | null>(null);
  const [isLoadingCommits, setIsLoadingCommits] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSavingRepo, setIsSavingRepo] = useState(false);
  const [isDisconnecting, setIsDisconnecting] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const installationIdParam = searchParams.get('installation_id');
  const stateParam = searchParams.get('state');

  const loadCommits = useCallback(async (projectId: string) => {
    try {
      setIsLoadingCommits(true);
      setCommitsMessage(null);
      const res = await api.getGithubCommits(projectId);
      setCommits(res.commits || []);
      setCommitsBranch(res.branch || 'main');
      if (res.message && (!res.commits || res.commits.length === 0)) {
        setCommitsMessage(res.message);
      }
    } catch (err: any) {
      setCommits([]);
      setCommitsMessage(err?.message || 'Unable to load recent commits.');
    } finally {
      setIsLoadingCommits(false);
    }
  }, []);

  const loadStatus = useCallback(
    async (projectId?: string) => {
      const targetProjectId = projectId || activeProject?.id;
      if (!targetProjectId) {
        setIsLoading(false);
        return;
      }

      try {
        setIsLoading(true);
        const res = await api.getGithubIntegrationStatus(targetProjectId);
        setStatus(res);

        if (res.project?.githubRepoOwner && res.project?.githubRepoName) {
          setSelectedRepo(`${res.project.githubRepoOwner}/${res.project.githubRepoName}`);
          setCommitsBranch(res.project.githubDefaultBranch || 'main');
          await loadCommits(res.project.id);
        } else {
          setSelectedRepo('');
          setCommits([]);
          setCommitsBranch(res.project?.githubDefaultBranch || 'main');
          setCommitsMessage(null);
        }

        if (res.project?.githubInstallation?.installationId) {
          const reposRes = await api.getGithubRepositories(
            res.project.githubInstallation.installationId,
            res.project.id,
          );
          setRepositories(reposRes.repositories || []);
        } else {
          setRepositories([]);
        }
      } catch (err: any) {
        setMessage({ type: 'error', text: err?.message || 'Failed to load GitHub status.' });
      } finally {
        setIsLoading(false);
      }
    },
    [activeProject?.id, loadCommits],
  );

  // Finalize GitHub App install callback or load active project status
  useEffect(() => {
    if (authLoading) return;

    if (installationIdParam) {
      const targetProjectId = stateParam || activeProject?.id;
      if (!targetProjectId) {
        setMessage({
          type: 'error',
          text: 'No project selected to link this GitHub App installation.',
        });
        setIsLoading(false);
        return;
      }

      const finalizeInstall = async () => {
        try {
          setIsLoading(true);
          const res = await api.installGithubApp(
            Number(installationIdParam),
            targetProjectId,
            stateParam || undefined,
          );

          if (stateParam && activeProject?.id !== stateParam) {
            const matchedProject = projects.find((p) => p.id === stateParam);
            if (matchedProject) {
              setActiveProject(matchedProject);
            }
          }

          setMessage({
            type: 'success',
            text: `Successfully connected GitHub App for @${res.installation.accountLogin}!`,
          });
          router.replace('/settings/integrations');
          await loadStatus(targetProjectId);
        } catch (err: any) {
          setMessage({
            type: 'error',
            text: err?.message || 'Failed to complete GitHub App installation.',
          });
          setIsLoading(false);
        }
      };
      finalizeInstall();
      return;
    }

    // Reset stale project-specific UI state before fetching the newly selected project
    setRepositories([]);
    setCommits([]);
    setSelectedRepo('');
    setCommitsMessage(null);
    loadStatus(activeProject?.id);
  }, [
    authLoading,
    installationIdParam,
    stateParam,
    activeProject?.id,
    projects,
    setActiveProject,
    router,
    loadStatus,
  ]);

  const handleLinkRepo = async () => {
    const projectId = activeProject?.id || status?.project?.id;
    if (!selectedRepo || !projectId) return;
    const [owner, name] = selectedRepo.split('/');
    if (!owner || !name) return;

    const matchedRepo = repositories.find((r) => r.fullName === selectedRepo);

    try {
      setIsSavingRepo(true);
      setMessage(null);
      await api.linkGithubRepository(
        projectId,
        owner,
        name,
        matchedRepo?.defaultBranch,
      );
      setMessage({
        type: 'success',
        text: `Linked repository ${selectedRepo} (${matchedRepo?.defaultBranch || 'main'}) to project "${status?.project?.name || activeProject?.name}".`,
      });
      await loadStatus(projectId);
    } catch (err: any) {
      setMessage({ type: 'error', text: err?.message || 'Failed to link repository.' });
    } finally {
      setIsSavingRepo(false);
    }
  };

  const handleDisconnect = async () => {
    const projectId = activeProject?.id || status?.project?.id;
    if (!projectId) return;
    if (!confirm('Are you sure you want to disconnect GitHub from this project?')) return;

    try {
      setIsDisconnecting(true);
      setMessage(null);
      await api.disconnectGithub(projectId);
      setMessage({ type: 'success', text: 'GitHub disconnected successfully.' });
      await loadStatus(projectId);
    } catch (err: any) {
      setMessage({ type: 'error', text: err?.message || 'Failed to disconnect.' });
    } finally {
      setIsDisconnecting(false);
    }
  };

  const activeRepoLinked = Boolean(
    status?.project?.githubRepoOwner && status?.project?.githubRepoName,
  );
  const currentProjectId = activeProject?.id || status?.project?.id;

  return (
    <div className="bg-background text-foreground flex flex-col font-sans">
      <main className="flex-1 max-w-5xl w-full mx-auto p-4 sm:p-6 lg:p-8 space-y-8">
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-border/80">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground">
                Ecosystem Integrations
              </h1>
              <span className="rounded-full bg-primary/10 border border-primary/20 px-2.5 py-0.5 text-xs font-semibold text-primary">
                v2.0
              </span>
              {activeProject && (
                <span className="rounded-full bg-secondary border border-border px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                  Project: <strong className="text-foreground">{activeProject.name}</strong>
                </span>
              )}
            </div>
            <p className="text-sm text-muted-foreground mt-1 max-w-2xl">
              Connect TracePulse directly to your GitHub organizations and repositories for autonomous
              incident post-mortems, 1-click issue triage, and suspect commit correlation.
            </p>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => loadStatus(currentProjectId)}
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
                  Authorize only the repositories you want this project to inspect and open issues against.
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
                  <span>Workspace Fallback Active</span>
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
                    Target Repository for &quot;{status.project.name}&quot;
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
                          {repo.fullName} ({repo.defaultBranch}) {repo.private ? '(private)' : '(public)'}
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

                {activeRepoLinked && (
                  <div className="flex flex-wrap items-center gap-2.5 pt-2 text-xs text-muted-foreground">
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
                    <span className="inline-flex items-center gap-1 rounded-md bg-secondary px-2 py-0.5 font-mono text-[11px] text-foreground border border-border">
                      <GitBranch className="h-3 w-3 text-primary" />
                      {status.project.githubDefaultBranch || 'main'}
                    </span>
                  </div>
                )}
              </div>

              {/* Recent Commits Preview Panel */}
              {activeRepoLinked && (
                <div className="p-5 rounded-xl border border-border bg-background/50 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                          <GitCommit className="h-4 w-4 text-primary" />
                          <span>Recent Commits</span>
                        </h4>
                        <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 border border-primary/20 px-2 py-0.5 text-[11px] font-mono text-primary">
                          <GitBranch className="h-3 w-3" />
                          {commitsBranch}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Live commits read via your GitHub App installation token for suspect commit RCA correlation.
                      </p>
                    </div>

                    <Button
                      variant="outline"
                      size="sm"
                      isLoading={isLoadingCommits}
                      onClick={() => status.project?.id && loadCommits(status.project.id)}
                      leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                    >
                      Refresh Commits
                    </Button>
                  </div>

                  {isLoadingCommits ? (
                    <div className="space-y-2">
                      {[1, 2, 3].map((row) => (
                        <div
                          key={row}
                          className="h-14 rounded-lg bg-secondary/40 border border-border/60 animate-pulse"
                        />
                      ))}
                    </div>
                  ) : commits.length > 0 ? (
                    <div className="divide-y divide-border/70 rounded-lg border border-border bg-card/50">
                      {commits.map((commit) => (
                        <div
                          key={commit.sha}
                          className="flex items-start justify-between gap-3 p-3.5 hover:bg-secondary/30 transition-colors"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="rounded bg-primary/10 border border-primary/20 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-primary">
                                {commit.shortSha}
                              </span>
                              <span className="text-xs sm:text-sm font-medium text-foreground truncate max-w-xl">
                                {commit.message}
                              </span>
                            </div>
                            <div className="text-[11px] text-muted-foreground flex items-center gap-2 flex-wrap">
                              <span>
                                {commit.authorName}
                                {commit.authorLogin ? ` (@${commit.authorLogin})` : ''}
                              </span>
                              <span>•</span>
                              <span>{timeAgo(commit.pushedAt)}</span>
                            </div>
                          </div>

                          <a
                            href={commit.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline shrink-0"
                          >
                            <span>View</span>
                            <ArrowUpRight className="h-3 w-3" />
                          </a>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="p-4 rounded-lg border border-border/70 bg-secondary/20 text-xs text-muted-foreground">
                      {commitsMessage || `No recent commits found on branch "${commitsBranch}".`}
                    </div>
                  )}
                </div>
              )}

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
                    Click the button to open GitHub, select your repositories, and authorize TracePulse for{' '}
                    <span className="font-semibold text-foreground">
                      {status.project?.name || activeProject?.name || 'this project'}
                    </span>
                    .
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
            /* UNCONFIGURED APP STATE: Clean end-user status notice */
            <div className="p-5 rounded-xl bg-secondary/40 border border-border space-y-3 text-xs sm:text-sm">
              <div className="flex items-center gap-2 font-semibold text-foreground">
                <Info className="h-4 w-4 text-primary shrink-0" />
                <span>GitHub App Integration Currently Unavailable</span>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                1-Click GitHub App repository authorization is not currently enabled on this TracePulse
                instance. Please contact your platform or workspace administrator to enable the TracePulse
                GitHub App before connecting repositories.
              </p>

              {status?.isPatConfigured && (
                <div className="pt-3 border-t border-border/80 flex items-center gap-2 text-xs text-emerald-400">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>
                    Workspace fallback configuration is active for automated incident issue creation.
                  </span>
                </div>
              )}
            </div>
          )}
        </Card>

        {/* Slack Incoming Webhooks Integration Card */}
        <SlackIntegrationCard
          projectId={currentProjectId}
          projectName={status?.project?.name || activeProject?.name}
        />

        {/* Multi-Tenant Cloud Deployments (Render & Vercel) Card */}
        <CloudDeploymentsCard
          projectId={currentProjectId}
          projectName={status?.project?.name || activeProject?.name}
        />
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
