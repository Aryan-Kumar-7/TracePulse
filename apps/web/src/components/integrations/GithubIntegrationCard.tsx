'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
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
import { cn, timeAgo, toSafeHttpUrl } from '@/lib/utils';
import type {
  GithubCommitItem,
  GithubIntegrationStatus,
  GithubRepository,
} from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Select } from '@/components/ui/Select';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/Toast';

export interface GithubIntegrationCardProps {
  projectId?: string;
  projectName?: string;
}

export function GithubIntegrationCard({
  projectId,
  projectName,
}: GithubIntegrationCardProps) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { projects, setActiveProject, isLoading: authLoading } = useAuth();
  const { toast } = useToast();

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
  const [confirmDisconnectOpen, setConfirmDisconnectOpen] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const requestSeqRef = useRef(0);
  const installationIdParam = searchParams.get('installation_id');
  const stateParam = searchParams.get('state');

  const loadCommits = useCallback(async (targetProjectId: string, seq?: number) => {
    try {
      setIsLoadingCommits(true);
      setCommitsMessage(null);
      const res = await api.getGithubCommits(targetProjectId);
      if (seq !== undefined && requestSeqRef.current !== seq) return;
      setCommits(res.commits || []);
      setCommitsBranch(res.branch || 'main');
      if (res.message && (!res.commits || res.commits.length === 0)) {
        setCommitsMessage(res.message);
      }
    } catch (err: any) {
      if (seq !== undefined && requestSeqRef.current !== seq) return;
      setCommits([]);
      setCommitsMessage(err?.message || 'Unable to load recent commits.');
    } finally {
      if (seq === undefined || requestSeqRef.current === seq) {
        setIsLoadingCommits(false);
      }
    }
  }, []);

  const loadStatus = useCallback(
    async (targetId?: string) => {
      const id = targetId || projectId;
      const seq = ++requestSeqRef.current;

      if (!id) {
        setStatus(null);
        setRepositories([]);
        setCommits([]);
        setSelectedRepo('');
        setIsLoading(false);
        return;
      }

      try {
        setIsLoading(true);
        const res = await api.getGithubIntegrationStatus(id);
        if (requestSeqRef.current !== seq) return;

        setStatus(res);

        if (res.project?.githubRepoOwner && res.project?.githubRepoName) {
          setSelectedRepo(`${res.project.githubRepoOwner}/${res.project.githubRepoName}`);
          setCommitsBranch(res.project.githubDefaultBranch || 'main');
          await loadCommits(res.project.id, seq);
        } else {
          setSelectedRepo('');
          setCommits([]);
          setCommitsBranch(res.project?.githubDefaultBranch || 'main');
          setCommitsMessage(null);
        }

        if (requestSeqRef.current !== seq) return;

        if (res.project?.githubInstallation?.installationId) {
          const reposRes = await api.getGithubRepositories(
            res.project.githubInstallation.installationId,
            res.project.id,
          );
          if (requestSeqRef.current !== seq) return;
          setRepositories(reposRes.repositories || []);
        } else {
          setRepositories([]);
        }
      } catch (err: any) {
        if (requestSeqRef.current !== seq) return;
        setFeedback({
          type: 'error',
          text: err?.message || 'Failed to load GitHub status.',
        });
      } finally {
        if (requestSeqRef.current === seq) {
          setIsLoading(false);
        }
      }
    },
    [projectId, loadCommits],
  );

  // Handle GitHub App install callback or project change
  useEffect(() => {
    if (authLoading) return;

    if (installationIdParam) {
      if (!stateParam) {
        setFeedback({
          type: 'error',
          text: 'Missing GitHub installation state. Please restart GitHub App connection from Settings.',
        });
        setIsLoading(false);
        return;
      }

      const finalizeInstall = async () => {
        try {
          setIsLoading(true);
          const res = await api.installGithubApp(
            Number(installationIdParam),
            undefined,
            stateParam,
          );

          const linkedProjectId = res.project?.id;
          if (linkedProjectId && projectId !== linkedProjectId) {
            const matchedProject = projects.find((p) => p.id === linkedProjectId);
            if (matchedProject) setActiveProject(matchedProject);
          }

          setFeedback({
            type: 'success',
            text: `Connected GitHub App for @${res.installation.accountLogin}.`,
          });
          toast({
            variant: 'success',
            title: 'GitHub App connected',
            description: `Authorized @${res.installation.accountLogin}. Select a repository below.`,
          });
          router.replace('/settings/integrations');
          await loadStatus(linkedProjectId || projectId);
        } catch (err: any) {
          setFeedback({
            type: 'error',
            text: err?.message || 'Failed to complete GitHub App installation.',
          });
          setIsLoading(false);
        }
      };

      finalizeInstall();
      return;
    }

    setFeedback(null);
    setRepositories([]);
    setCommits([]);
    setSelectedRepo('');
    setCommitsMessage(null);
    loadStatus(projectId);
  }, [
    authLoading,
    installationIdParam,
    stateParam,
    projectId,
    projects,
    setActiveProject,
    router,
    loadStatus,
    toast,
  ]);

  const handleLinkRepo = async () => {
    const targetProjectId = projectId || status?.project?.id;
    if (!selectedRepo || !targetProjectId) return;
    const [owner, name] = selectedRepo.split('/');
    if (!owner || !name) return;

    const matchedRepo = repositories.find((r) => r.fullName === selectedRepo);

    try {
      setIsSavingRepo(true);
      setFeedback(null);
      await api.linkGithubRepository(
        targetProjectId,
        owner,
        name,
        matchedRepo?.defaultBranch,
      );
      const successText = `Linked repository ${selectedRepo} (${matchedRepo?.defaultBranch || 'main'}) to "${status?.project?.name || projectName || 'project'}".`;
      setFeedback({ type: 'success', text: successText });
      toast({ variant: 'success', title: 'Repository linked', description: selectedRepo });
      await loadStatus(targetProjectId);
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Failed to link repository.' });
    } finally {
      setIsSavingRepo(false);
    }
  };

  const handleDisconnect = async () => {
    const targetProjectId = projectId || status?.project?.id;
    if (!targetProjectId) return;

    try {
      setIsDisconnecting(true);
      setFeedback(null);
      await api.disconnectGithub(targetProjectId);
      setConfirmDisconnectOpen(false);
      setFeedback({ type: 'success', text: 'GitHub disconnected successfully.' });
      toast({ variant: 'success', title: 'GitHub App disconnected' });
      await loadStatus(targetProjectId);
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Failed to disconnect GitHub.' });
    } finally {
      setIsDisconnecting(false);
    }
  };

  const activeRepoLinked = Boolean(
    status?.project?.githubRepoOwner && status?.project?.githubRepoName,
  );
  const currentProjectId = projectId || status?.project?.id;
  const currentProjectName = status?.project?.name || projectName || 'this project';

  return (
    <Card className="p-6 sm:p-8 border-border bg-card/70 backdrop-blur-sm space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-border/80">
        <div className="flex items-center gap-3.5">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-900 dark:bg-zinc-800 text-white border border-border shadow-md shrink-0">
            <Github className="h-6 w-6" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-lg font-bold text-foreground tracking-tight">
                GitHub Integration
              </h3>
              <span className="rounded-full bg-blue-500/10 text-blue-700 dark:text-blue-400 border border-blue-500/20 px-2 py-0.5 text-[10px] font-semibold uppercase font-mono">
                1-Click App
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Authorize repositories for{' '}
              <span className="font-semibold text-foreground">{currentProjectName}</span> to
              enable suspect commit correlation and automated GitHub issues.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {status?.project?.githubInstallation ? (
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-400">
              <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
              <span>Connected via GitHub App</span>
            </div>
          ) : status?.isPatConfigured ? (
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-amber-500/15 border border-amber-500/30 text-amber-700 dark:text-amber-400">
              <Key className="h-3 w-3" />
              <span>Workspace Fallback Active</span>
            </div>
          ) : (
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-secondary border border-border text-muted-foreground">
              <span>Not Connected</span>
            </div>
          )}

          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            onClick={() => loadStatus(currentProjectId)}
            disabled={isLoading}
            title="Refresh GitHub integration status"
            aria-label="Refresh GitHub status"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', isLoading && 'animate-spin')} />
          </Button>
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

      {isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-20 w-full rounded-xl" />
          <Skeleton className="h-28 w-full rounded-xl" />
        </div>
      ) : status?.project?.githubInstallation ? (
        <div className="space-y-6">
          {/* Account Banner */}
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

          {/* Repository Selector */}
          <div className="p-5 rounded-xl border border-border bg-background/50 space-y-4">
            <div>
              <h4 className="text-sm font-semibold text-foreground">
                Target Repository for &quot;{status.project.name}&quot;
              </h4>
              <p className="text-xs text-muted-foreground mt-0.5">
                Select which GitHub repository receives automated issues and suspect commit RCA.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <div className="w-full sm:flex-1">
                <Select
                  aria-label="Select target GitHub repository"
                  wrapperClassName="w-full"
                  className="h-10 font-mono text-xs sm:text-sm"
                  value={selectedRepo}
                  onChange={(e) => setSelectedRepo(e.target.value)}
                >
                  <option value="">
                    -- Choose a granted repository ({repositories.length} available) --
                  </option>
                  {repositories.map((repo) => (
                    <option key={repo.id} value={repo.fullName}>
                      {repo.fullName} ({repo.defaultBranch}){' '}
                      {repo.private ? '(private)' : '(public)'}
                    </option>
                  ))}
                </Select>
              </div>

              <Button
                type="button"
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
                <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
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
                    Live commits read via your GitHub App installation token for suspect commit RCA.
                  </p>
                </div>

                <Button
                  type="button"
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
                    <Skeleton key={row} className="h-14 w-full rounded-lg" />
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

                      {toSafeHttpUrl(commit.url) && (
                        <a
                          href={toSafeHttpUrl(commit.url)!}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline shrink-0"
                        >
                          <span>View</span>
                          <ArrowUpRight className="h-3 w-3" />
                        </a>
                      )}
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
              type="button"
              variant="outline"
              size="sm"
              isLoading={isDisconnecting}
              onClick={() => setConfirmDisconnectOpen(true)}
              leftIcon={<Trash2 className="h-3.5 w-3.5 text-destructive" />}
              className="text-destructive hover:bg-destructive/10 hover:border-destructive/30"
            >
              Disconnect GitHub App
            </Button>
          </div>
        </div>
      ) : status?.isAppConfigured && status.installUrl ? (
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
              <div className="flex items-center gap-2 text-xs font-semibold text-purple-700 dark:text-purple-400">
                <Lock className="h-4 w-4" />
                <span>Granular Repo Scope</span>
              </div>
              <p className="text-xs text-muted-foreground">
                Select only the specific repositories you want TracePulse to monitor and post to.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-secondary/30 border border-border/80 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                <Zap className="h-4 w-4" />
                <span>Autonomous Triage</span>
              </div>
              <p className="text-xs text-muted-foreground">
                1-click incident issue creation and suspect commit correlation right from the
                dashboard.
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 p-5 rounded-xl bg-primary/[0.04] border border-primary/20">
            <div>
              <h4 className="text-sm font-bold text-foreground">Ready to Connect GitHub</h4>
              <p className="text-xs text-muted-foreground mt-0.5">
                Click the button to open GitHub, select your repositories, and authorize TracePulse
                for <span className="font-semibold text-foreground">{currentProjectName}</span>.
              </p>
            </div>

            <a
              href={status.installUrl}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-white border border-border shadow-lg transition-all select-none shrink-0"
            >
              <Github className="h-4 w-4" />
              <span>Connect with GitHub</span>
              <ExternalLink className="h-3.5 w-3.5 opacity-75" />
            </a>
          </div>
        </div>
      ) : (
        <div className="p-5 rounded-xl bg-secondary/40 border border-border space-y-3 text-xs sm:text-sm">
          <div className="flex items-center gap-2 font-semibold text-foreground">
            <Info className="h-4 w-4 text-primary shrink-0" />
            <span>GitHub App Integration Currently Unavailable</span>
          </div>
          <p className="text-xs text-muted-foreground leading-relaxed">
            1-Click GitHub App repository authorization is not currently enabled on this TracePulse
            instance. Please contact your platform or workspace administrator to enable the
            TracePulse GitHub App before connecting repositories.
          </p>

          {status?.isPatConfigured && (
            <div className="pt-3 border-t border-border/80 flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                Workspace fallback configuration is active for automated incident issue creation.
              </span>
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={confirmDisconnectOpen}
        onOpenChange={setConfirmDisconnectOpen}
        title="Disconnect GitHub App?"
        description={`This will unlink GitHub from "${currentProjectName}" and disable automated GitHub issue creation and suspect commit correlation for this project.`}
        confirmLabel="Disconnect GitHub"
        isLoading={isDisconnecting}
        onConfirm={handleDisconnect}
      />
    </Card>
  );
}
