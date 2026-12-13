'use client';

import React, { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  Bell,
  Bot,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileText,
  GitCommit,
  Github,
  Layers,
  MessageSquare,
  Rocket,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import type { Incident, IncidentStatus } from '@/lib/types';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { cn, formatMs, formatPercent, timeAgo, toSafeHttpUrl } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { IncidentStatusBadge, SeverityBadge } from '@/components/ui/Badge';
import { useToast } from '@/components/ui/Toast';
import { MarkdownPostMortem } from './MarkdownPostMortem';
import { IncidentAiChat } from './IncidentAiChat';

export function resolveIncidentSeverity(incident: Incident): string {
  if (incident.severity) return incident.severity;
  if (incident.summary.includes('P1') || incident.errorRate >= 20) return 'P1';
  return 'P2';
}

export interface IncidentDetailPanelProps {
  incident: Incident;
  onViewTrace?: (traceId: string) => void;
  onIncidentUpdated?: (updated: Incident) => void;
  onBeforeNavigateTrace?: () => void;
  showHeader?: boolean;
}

export function IncidentDetailPanel({
  incident,
  onViewTrace,
  onIncidentUpdated,
  onBeforeNavigateTrace,
  showHeader = true,
}: IncidentDetailPanelProps) {
  const { isAuthenticated } = useAuth();
  const { toast } = useToast();

  const [detailTab, setDetailTab] = useState<'report' | 'chat'>('report');
  const [chatMessageCount, setChatMessageCount] = useState<number | null>(null);
  const [isDiagnosing, setIsDiagnosing] = useState(false);
  const [isCreatingIssue, setIsCreatingIssue] = useState(false);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState(false);

  useEffect(() => {
    setDetailTab('report');
    setChatMessageCount(null);
    setErrorMsg(null);
  }, [incident.id]);

  const handleReDiagnose = async () => {
    try {
      setIsDiagnosing(true);
      setErrorMsg(null);
      const updated = await api.diagnoseIncident(
        incident.id,
        incident.traceId || undefined,
      );
      onIncidentUpdated?.(updated);
      toast({ variant: 'success', title: 'AI post-mortem regenerated' });
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to re-diagnose incident with AI.');
    } finally {
      setIsDiagnosing(false);
    }
  };

  const handleCreateGithubIssue = async () => {
    try {
      setIsCreatingIssue(true);
      setErrorMsg(null);
      const updated = await api.createGithubIssue(incident.id);
      onIncidentUpdated?.(updated);
      toast({
        variant: 'success',
        title: `GitHub issue #${updated.githubIssueNumber ?? ''} opened`,
      });
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to create GitHub issue.');
    } finally {
      setIsCreatingIssue(false);
    }
  };

  const handleToggleResolve = async () => {
    const nextStatus: IncidentStatus =
      incident.status === 'RESOLVED' ? 'OPEN' : 'RESOLVED';
    try {
      setIsUpdatingStatus(true);
      setErrorMsg(null);
      const updated = await api.updateIncidentStatus(incident.id, nextStatus);
      onIncidentUpdated?.(updated);
      toast({
        variant: 'success',
        title: nextStatus === 'RESOLVED' ? 'Incident resolved' : 'Incident reopened',
      });
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to update incident status.');
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const copyIncidentId = () => {
    navigator.clipboard.writeText(incident.id);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
  };

  const severity = resolveIncidentSeverity(incident);

  return (
    <div className="space-y-5">
      {showHeader && (
        <div className="space-y-3 pb-4 border-b border-border/80">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap min-w-0">
              <span className="text-lg sm:text-xl font-extrabold tracking-tight text-foreground truncate">
                {incident.serviceName} Incident
              </span>
              <SeverityBadge severity={severity} />
              <IncidentStatusBadge status={incident.status} />
            </div>

            <div className="flex items-center gap-1.5 text-xs text-muted-foreground font-mono">
              <span>ID:</span>
              <button
                type="button"
                onClick={copyIncidentId}
                className="inline-flex items-center gap-1 text-primary hover:underline"
                title="Copy Incident ID"
              >
                <span className="truncate max-w-[160px] sm:max-w-none">{incident.id}</span>
                {copiedId ? (
                  <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                ) : (
                  <Copy className="h-3 w-3 shrink-0" />
                )}
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {toSafeHttpUrl(incident.githubIssueUrl) ? (
              <a
                href={toSafeHttpUrl(incident.githubIssueUrl)!}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-white border border-border transition-colors shadow-sm"
              >
                <Github className="h-3.5 w-3.5" />
                <span>Issue #{incident.githubIssueNumber}</span>
                <ExternalLink className="h-3 w-3 opacity-70" />
              </a>
            ) : !incident.githubIssueUrl ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                isLoading={isCreatingIssue}
                onClick={handleCreateGithubIssue}
                leftIcon={<Github className="h-3.5 w-3.5 text-foreground" />}
              >
                {isCreatingIssue ? 'Opening...' : 'Create GitHub Issue'}
              </Button>
            ) : null}

            {incident.traceId && onViewTrace && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  onBeforeNavigateTrace?.();
                  onViewTrace(incident.traceId!);
                }}
                leftIcon={<Layers className="h-3.5 w-3.5 text-primary" />}
                rightIcon={<ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground" />}
              >
                Inspect Trace
              </Button>
            )}

            <Button
              type="button"
              variant="outline"
              size="sm"
              isLoading={isUpdatingStatus}
              onClick={handleToggleResolve}
              leftIcon={
                incident.status === 'RESOLVED' ? (
                  <RotateCcw className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                )
              }
            >
              {incident.status === 'RESOLVED' ? 'Reopen' : 'Resolve'}
            </Button>

            {isAuthenticated && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                isLoading={isDiagnosing}
                onClick={handleReDiagnose}
                leftIcon={<Sparkles className="h-3.5 w-3.5 text-amber-200" />}
              >
                {isDiagnosing ? 'Re-Synthesizing...' : 'Re-Diagnose AI'}
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Alert Delivery Status Strip */}
      {(incident.alertDispatchedAt ||
        incident.resolvedAlertDispatchedAt ||
        incident.alertLastError) && (
        <div className="flex flex-wrap items-center gap-3 px-3 py-2 rounded-lg bg-secondary/40 border border-border/70 text-[11px]">
          <Bell className="h-3.5 w-3.5 text-primary shrink-0" />
          {incident.alertDispatchedAt && (
            <span className="text-emerald-700 dark:text-emerald-400 font-medium">
              Alert dispatched {timeAgo(incident.alertDispatchedAt)}
            </span>
          )}
          {incident.resolvedAlertDispatchedAt && (
            <span className="text-emerald-700 dark:text-emerald-400 font-medium">
              • Resolution alert sent {timeAgo(incident.resolvedAlertDispatchedAt)}
            </span>
          )}
          {incident.alertLastError && (
            <span className="text-destructive font-medium">
              • Delivery warning: {incident.alertLastError}
            </span>
          )}
        </div>
      )}

      {/* Metric Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-xl bg-secondary/50 border border-border/80 font-sans text-xs">
        <div>
          <div className="text-[10px] uppercase font-semibold text-muted-foreground">
            Error Rate Spike
          </div>
          <div className="text-base font-bold text-destructive mt-0.5 tabular-nums">
            {formatPercent(incident.errorRate)}
          </div>
        </div>
        <div>
          <div className="text-[10px] uppercase font-semibold text-muted-foreground">
            P99 Tail Latency
          </div>
          <div className="text-base font-bold text-amber-600 dark:text-amber-400 mt-0.5 tabular-nums">
            {formatMs(incident.p99LatencyMs)}
          </div>
        </div>
        <div>
          <div className="text-[10px] uppercase font-semibold text-muted-foreground">
            First Detected
          </div>
          <div className="text-xs text-foreground/85 mt-1">{timeAgo(incident.createdAt)}</div>
        </div>
        <div>
          <div className="text-[10px] uppercase font-semibold text-muted-foreground">
            Target Project
          </div>
          <div className="text-xs text-primary font-medium mt-1 truncate">
            {incident.project?.name || 'TracePulse Core'}
          </div>
        </div>
      </div>

      {/* Suspect Commit Banner */}
      {incident.suspectCommitSha && (
        <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-purple-500/10 border border-purple-500/20 text-xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-purple-500/20 text-purple-700 dark:text-purple-400 shrink-0">
              <GitCommit className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <span className="font-semibold text-purple-700 dark:text-purple-300">
                Correlated Suspect Commit:
              </span>{' '}
              <span className="text-foreground font-mono text-[11px] font-bold">
                {incident.suspectCommitSha.slice(0, 7)}
              </span>
              {incident.suspectCommitMessage && (
                <span className="text-muted-foreground ml-1.5">
                  &quot;{incident.suspectCommitMessage}&quot;
                </span>
              )}
              {incident.suspectCommitAuthor && (
                <span className="text-purple-700 dark:text-purple-400 ml-1.5 font-medium">
                  by {incident.suspectCommitAuthor}
                </span>
              )}
            </div>
          </div>
              {toSafeHttpUrl(incident.suspectCommitUrl) && (
                <a
                  href={toSafeHttpUrl(incident.suspectCommitUrl)!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-purple-700 dark:text-purple-300 hover:underline transition-colors shrink-0"
                >
                  <span>View Commit</span>
                  <ArrowUpRight className="h-3 w-3" />
                </a>
              )}
        </div>
      )}

      {/* Suspect Deployment Banner */}
      {incident.suspectDeployment && (
        <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-indigo-500/10 border border-indigo-500/25 text-xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-500/20 text-indigo-700 dark:text-indigo-400 shrink-0">
              <Rocket className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <span className="font-semibold text-indigo-700 dark:text-indigo-300">
                Correlated Suspect Deployment:
              </span>{' '}
              <span className="text-foreground font-medium">
                Occurred {incident.deployLagMinutes ?? 0}m after{' '}
                <strong className="font-mono">{incident.suspectDeployment.provider}</strong>{' '}
                {incident.suspectDeployment.environment} deploy{' '}
                <span className="font-mono font-bold">
                  {incident.suspectDeployment.externalDeployId}
                </span>
              </span>
              {incident.suspectDeployment.branch && (
                <span className="text-muted-foreground ml-1.5">
                  on branch{' '}
                  <code className="font-mono text-foreground">
                    {incident.suspectDeployment.branch}
                  </code>
                </span>
              )}
              {incident.suspectDeployment.commitAuthor && (
                <span className="text-indigo-700 dark:text-indigo-400 ml-1.5 font-medium">
                  by @{incident.suspectDeployment.commitAuthor}
                </span>
              )}
            </div>
          </div>
          {toSafeHttpUrl(incident.suspectDeployment.deployUrl) && (
            <a
              href={toSafeHttpUrl(incident.suspectDeployment.deployUrl)!}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 hover:underline transition-colors shrink-0"
            >
              <span>View Deploy</span>
              <ArrowUpRight className="h-3 w-3" />
            </a>
          )}
        </div>
      )}

      {!showHeader && (
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border/80">
          <div className="flex items-center gap-2 text-xs text-muted-foreground font-sans">
            <Bot className="h-4 w-4 text-telemetry-purple" />
            <span>Automated AI Synthesis (Gemini / Heuristic Engine)</span>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {toSafeHttpUrl(incident.githubIssueUrl) ? (
              <a
                href={toSafeHttpUrl(incident.githubIssueUrl)!}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-white border border-border transition-colors shadow-sm"
              >
                <Github className="h-3.5 w-3.5" />
                <span>Issue #{incident.githubIssueNumber}</span>
                <ExternalLink className="h-3 w-3 opacity-70" />
              </a>
            ) : !incident.githubIssueUrl ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                isLoading={isCreatingIssue}
                onClick={handleCreateGithubIssue}
                leftIcon={<Github className="h-3.5 w-3.5 text-foreground" />}
              >
                {isCreatingIssue ? 'Opening Issue...' : 'Create GitHub Issue'}
              </Button>
            ) : null}

            {incident.traceId && onViewTrace && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  onBeforeNavigateTrace?.();
                  onViewTrace(incident.traceId!);
                }}
                leftIcon={<Layers className="h-3.5 w-3.5 text-primary" />}
                rightIcon={<ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground" />}
              >
                Inspect Failing Trace
              </Button>
            )}

            <Button
              type="button"
              variant="outline"
              size="sm"
              isLoading={isUpdatingStatus}
              onClick={handleToggleResolve}
              leftIcon={
                incident.status === 'RESOLVED' ? (
                  <RotateCcw className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                )
              }
            >
              {incident.status === 'RESOLVED' ? 'Reopen' : 'Resolve'}
            </Button>

            {isAuthenticated && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                isLoading={isDiagnosing}
                onClick={handleReDiagnose}
                leftIcon={<Sparkles className="h-3.5 w-3.5 text-amber-200" />}
              >
                {isDiagnosing ? 'Re-Synthesizing...' : 'Re-Diagnose with AI'}
              </Button>
            )}
          </div>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="p-3 rounded-lg bg-destructive/10 border border-destructive/30 text-destructive text-xs"
        >
          {errorMsg}
        </div>
      )}

      {/* AI Root Cause Post-Mortem & Interactive Investigator Chat */}
      <div className="rounded-xl border border-border/80 bg-background/60 p-4 sm:p-5 min-h-[340px]">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 mb-4 border-b border-border/80">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-secondary/60 border border-border">
            <button
              type="button"
              onClick={() => setDetailTab('report')}
              className={cn(
                'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all',
                detailTab === 'report'
                  ? 'bg-card text-foreground shadow-sm border border-border/80'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <FileText className="h-3.5 w-3.5 text-primary" />
              <span>Post-Mortem Report</span>
            </button>

            {isAuthenticated && (
              <button
                type="button"
                onClick={() => setDetailTab('chat')}
                className={cn(
                  'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all',
                  detailTab === 'chat'
                    ? 'bg-card text-foreground shadow-sm border border-border/80'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <MessageSquare className="h-3.5 w-3.5 text-telemetry-purple" />
                <span>AI Investigator Chat</span>
                {chatMessageCount !== null && chatMessageCount > 0 && (
                  <span className="ml-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-telemetry-purple/15 text-telemetry-purple">
                    {chatMessageCount}
                  </span>
                )}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider font-sans">
            <Bot className="h-3.5 w-3.5 text-telemetry-purple" />
            <span>
              {detailTab === 'chat'
                ? 'Interactive AI Troubleshooter'
                : 'Gemini Automated Post-Mortem'}
            </span>
          </div>
        </div>

        {detailTab === 'chat' && isAuthenticated ? (
          <IncidentAiChat
            incident={incident}
            onMessageCountChange={setChatMessageCount}
          />
        ) : (
          <MarkdownPostMortem content={incident.rootCauseMarkdown || ''} />
        )}
      </div>
    </div>
  );
}
