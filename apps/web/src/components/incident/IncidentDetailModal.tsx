'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  Bot,
  CheckCircle2,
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
import type { Incident } from '@/lib/types';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { cn, formatMs, formatPercent, timeAgo } from '@/lib/utils';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { SeverityBadge, IncidentStatusBadge } from '@/components/ui/Badge';
import { MarkdownPostMortem } from './MarkdownPostMortem';
import { IncidentAiChat } from './IncidentAiChat';

export interface IncidentDetailModalProps {
  incident: Incident | null;
  isOpen: boolean;
  onClose: () => void;
  onViewTrace?: (traceId: string) => void;
  onIncidentUpdated?: (updated: Incident) => void;
}

export function IncidentDetailModal({
  incident,
  isOpen,
  onClose,
  onViewTrace,
  onIncidentUpdated,
}: IncidentDetailModalProps) {
  const { isAuthenticated } = useAuth();
  const [activeTab, setActiveTab] = useState<'report' | 'chat'>('report');
  const [chatMessageCount, setChatMessageCount] = useState<number | null>(null);
  const [isDiagnosing, setIsDiagnosing] = useState(false);
  const [isCreatingIssue, setIsCreatingIssue] = useState(false);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setActiveTab('report');
    setChatMessageCount(null);
    setErrorMsg(null);
  }, [incident?.id, isOpen]);

  if (!incident) return null;

  const handleReDiagnose = async () => {
    try {
      setIsDiagnosing(true);
      setErrorMsg(null);
      const updated = await api.diagnoseIncident(incident.id, incident.traceId || undefined);
      if (onIncidentUpdated) {
        onIncidentUpdated(updated);
      }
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
      if (onIncidentUpdated) {
        onIncidentUpdated(updated);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to create GitHub issue.');
    } finally {
      setIsCreatingIssue(false);
    }
  };

  const handleToggleResolve = async () => {
    const nextStatus = incident.status === 'RESOLVED' ? 'OPEN' : 'RESOLVED';
    try {
      setIsUpdatingStatus(true);
      setErrorMsg(null);
      const updated = await api.updateIncidentStatus(incident.id, nextStatus);
      if (onIncidentUpdated) {
        onIncidentUpdated(updated);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to update incident status.');
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      maxWidth="4xl"
      title={
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-destructive/20 border border-destructive/30 text-destructive">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-base sm:text-lg font-bold text-foreground tracking-tight">
                {incident.serviceName} Incident Report
              </span>
              <SeverityBadge
                severity={
                  incident.summary.includes('P1')
                    ? 'P1'
                    : incident.errorRate > 20
                      ? 'P1'
                      : 'P2'
                }
              />
              <IncidentStatusBadge status={incident.status} />
            </div>
            <p className="text-xs text-muted-foreground mt-0.5 font-mono">
              ID: {incident.id}
            </p>
          </div>
        </div>
      }
    >
      <div className="space-y-5">
        {/* Metric Highlights Banner */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-xl bg-secondary/60 border border-border font-sans text-xs">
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
            <div className="text-xs text-foreground/80 mt-1">
              {timeAgo(incident.createdAt)}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase font-semibold text-muted-foreground">
              Target Project
            </div>
            <div className="text-xs text-primary font-medium mt-1">
              {incident.project?.name || 'TracePulse Core'}
            </div>
          </div>
        </div>

        {/* Suspect Commit Banner */}
        {incident.suspectCommitSha && (
          <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-purple-500/10 border border-purple-500/20 text-xs">
            <div className="flex items-center gap-2.5">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-purple-500/20 text-purple-600 dark:text-purple-400 shrink-0">
                <GitCommit className="h-4 w-4" />
              </div>
              <div>
                <span className="font-semibold text-purple-700 dark:text-purple-300">Correlated Suspect Commit:</span>{' '}
                <span className="text-foreground font-mono text-[11px] font-bold">
                  {incident.suspectCommitSha.slice(0, 7)}
                </span>
                {incident.suspectCommitMessage && (
                  <span className="text-muted-foreground ml-1.5">
                    &quot;{incident.suspectCommitMessage}&quot;
                  </span>
                )}
                {incident.suspectCommitAuthor && (
                  <span className="text-purple-600 dark:text-purple-400 ml-1.5 font-medium">
                    by {incident.suspectCommitAuthor}
                  </span>
                )}
              </div>
            </div>
            {incident.suspectCommitUrl && (
              <a
                href={incident.suspectCommitUrl}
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
            <div className="flex items-center gap-2.5">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 shrink-0">
                <Rocket className="h-4 w-4" />
              </div>
              <div>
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
                    on branch <code className="font-mono text-foreground">{incident.suspectDeployment.branch}</code>
                  </span>
                )}
                {incident.suspectDeployment.commitAuthor && (
                  <span className="text-indigo-600 dark:text-indigo-400 ml-1.5 font-medium">
                    by @{incident.suspectDeployment.commitAuthor}
                  </span>
                )}
              </div>
            </div>
            {incident.suspectDeployment.deployUrl && (
              <a
                href={incident.suspectDeployment.deployUrl}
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

        {/* Action Header: Re-Diagnose & Open Trace & GitHub */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border/80">
          <div className="flex items-center gap-2 text-xs text-muted-foreground font-sans">
            <Bot className="h-4 w-4 text-telemetry-purple" />
            <span>Automated AI Synthesis (Gemini / Heuristic Engine)</span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {incident.githubIssueUrl ? (
              <a
                href={incident.githubIssueUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#24292e] hover:bg-[#2f363d] text-white border border-white/10 transition-colors shadow-sm"
              >
                <Github className="h-3.5 w-3.5" />
                <span>Issue #{incident.githubIssueNumber}</span>
                <ExternalLink className="h-3 w-3 opacity-70" />
              </a>
            ) : (
              <Button
                variant="outline"
                size="sm"
                isLoading={isCreatingIssue}
                onClick={handleCreateGithubIssue}
                leftIcon={<Github className="h-3.5 w-3.5 text-foreground" />}
              >
                {isCreatingIssue ? 'Opening Issue...' : 'Create GitHub Issue'}
              </Button>
            )}

            {incident.traceId && onViewTrace && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  onClose();
                  onViewTrace(incident.traceId!);
                }}
                leftIcon={<Layers className="h-3.5 w-3.5 text-primary" />}
                rightIcon={<ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground" />}
              >
                Inspect Failing Trace
              </Button>
            )}

            <Button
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
                variant="primary"
                size="sm"
                isLoading={isDiagnosing}
                onClick={handleReDiagnose}
                leftIcon={<Sparkles className="h-3.5 w-3.5 text-amber-300" />}
              >
                {isDiagnosing ? 'Re-Synthesizing...' : 'Re-Diagnose with AI'}
              </Button>
            )}
          </div>
        </div>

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

        {errorMsg && (
          <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/30 text-destructive text-xs">
            {errorMsg}
          </div>
        )}

        {/* View Switcher: Post-Mortem Report vs AI Investigator Chat */}
        <div className="flex items-center gap-1 p-1 rounded-xl bg-secondary/60 border border-border w-fit">
          <button
            type="button"
            onClick={() => setActiveTab('report')}
            className={cn(
              'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all',
              activeTab === 'report'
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
              onClick={() => setActiveTab('chat')}
              className={cn(
                'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all',
                activeTab === 'chat'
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

        {/* Tab Content */}
        <div className="rounded-xl border border-border bg-background/60 p-5 min-h-[300px]">
          {activeTab === 'chat' && isAuthenticated ? (
            <IncidentAiChat
              incident={incident}
              onMessageCountChange={setChatMessageCount}
            />
          ) : (
            <MarkdownPostMortem content={incident.rootCauseMarkdown || ''} />
          )}
        </div>
      </div>
    </Modal>
  );
}
