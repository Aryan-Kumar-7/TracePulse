'use client';

import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Bell,
  Bot,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  FileText,
  GitCommit,
  Github,
  Layers,
  MessageSquare,
  Play,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import type { Incident, IncidentStatus } from '@/lib/types';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { formatDateTime, formatMs, formatPercent, timeAgo, cn } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { Badge, SeverityBadge, IncidentStatusBadge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import { MarkdownPostMortem } from './MarkdownPostMortem';
import { IncidentAiChat } from './IncidentAiChat';

export interface IncidentListProps {
  incidents: Incident[];
  onRefresh?: () => void;
  onViewTrace?: (traceId: string) => void;
}

export function IncidentList({
  incidents,
  onRefresh,
  onViewTrace,
}: IncidentListProps) {
  const { isAuthenticated, activeProject } = useAuth();
  const searchParams = useSearchParams();
  const urlIncidentId = searchParams?.get('id') || searchParams?.get('incidentId');
  const urlServiceName = searchParams?.get('serviceName') || '';

  // Select first incident by default or from URL
  const [selectedIncidentId, setSelectedIncidentId] = useState<string | null>(
    () => urlIncidentId || (incidents.length > 0 ? incidents[0].id : null),
  );

  useEffect(() => {
    if (urlIncidentId && incidents.some((i) => i.id === urlIncidentId)) {
      setSelectedIncidentId(urlIncidentId);
    } else if (!selectedIncidentId && incidents.length > 0) {
      setSelectedIncidentId(incidents[0].id);
    }
  }, [urlIncidentId, incidents]);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState(urlServiceName);

  useEffect(() => {
    if (urlServiceName) {
      setSearchQuery(urlServiceName);
    }
  }, [urlServiceName]);
  const [isScanning, setIsScanning] = useState(false);
  const [isDiagnosing, setIsDiagnosing] = useState(false);
  const [isCreatingIssue, setIsCreatingIssue] = useState(false);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [scanMessage, setScanMessage] = useState<string | null>(null);
  const [diagnoseError, setDiagnoseError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  const [detailTab, setDetailTab] = useState<'report' | 'chat'>('report');
  const [chatMessageCount, setChatMessageCount] = useState<number | null>(null);

  useEffect(() => {
    setDetailTab('report');
    setChatMessageCount(null);
  }, [selectedIncidentId]);

  const handleRunScan = async () => {
    try {
      setIsScanning(true);
      setScanMessage(null);
      const res = await api.triggerAnomalyCheck(activeProject?.id);
      setScanMessage(
        `Scan complete: Evaluated ${res.evaluatedServices} services. ${res.anomaliesBreached} anomalies breached.`,
      );
      if (onRefresh) onRefresh();
    } catch (err: any) {
      setScanMessage(`Scan error: ${err?.message || err}`);
    } finally {
      setIsScanning(false);
    }
  };

  const handleReDiagnose = async (incident: Incident) => {
    try {
      setIsDiagnosing(true);
      setDiagnoseError(null);
      const updated = await api.diagnoseIncident(incident.id, incident.traceId || undefined);
      if (onRefresh) onRefresh();
    } catch (err: any) {
      setDiagnoseError(err?.message || 'Failed to re-diagnose incident with AI.');
    } finally {
      setIsDiagnosing(false);
    }
  };

  const handleCreateGithubIssue = async (incident: Incident) => {
    try {
      setIsCreatingIssue(true);
      setDiagnoseError(null);
      await api.createGithubIssue(incident.id);
      if (onRefresh) onRefresh();
    } catch (err: any) {
      setDiagnoseError(err?.message || 'Failed to create GitHub issue.');
    } finally {
      setIsCreatingIssue(false);
    }
  };

  const handleToggleResolve = async (incident: Incident) => {
    const nextStatus: IncidentStatus =
      incident.status === 'RESOLVED' ? 'OPEN' : 'RESOLVED';
    try {
      setIsUpdatingStatus(true);
      setDiagnoseError(null);
      await api.updateIncidentStatus(incident.id, nextStatus);
      if (onRefresh) onRefresh();
    } catch (err: any) {
      setDiagnoseError(err?.message || 'Failed to update incident status.');
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const copyIncidentId = (id: string) => {
    navigator.clipboard.writeText(id);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
  };

  const filteredIncidents = incidents.filter((inc) => {
    if (statusFilter !== 'ALL' && inc.status !== statusFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        inc.serviceName.toLowerCase().includes(q) ||
        inc.summary.toLowerCase().includes(q) ||
        (inc.traceId && inc.traceId.toLowerCase().includes(q))
      );
    }
    return true;
  });

  // Active selected incident
  const activeIncident =
    incidents.find((i) => i.id === selectedIncidentId) ||
    (filteredIncidents.length > 0 ? filteredIncidents[0] : null);

  return (
    <div className="space-y-5">
      {/* Header and Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-foreground tracking-tight flex items-center gap-2.5">
            <ShieldAlert className="h-5 w-5 text-destructive" />
            AI Incident Post-Mortem Center
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Automated anomaly-triggered outages, critical failure paths, and Gemini-synthesized post-mortems
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="primary"
            size="sm"
            isLoading={isScanning}
            onClick={handleRunScan}
            leftIcon={<Play className="h-3.5 w-3.5 fill-current" />}
          >
            {isScanning ? 'Evaluating...' : 'Run Anomaly Scan'}
          </Button>
        </div>
      </div>

      {scanMessage && (
        <Card className="p-3 bg-primary/10 border-primary/20 text-xs text-primary flex items-center justify-between">
          <span>{scanMessage}</span>
          <button
            onClick={() => setScanMessage(null)}
            className="text-primary hover:text-foreground font-semibold"
          >
            ✕
          </button>
        </Card>
      )}

      {/* Filter and Search Bar */}
      <Card className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-2.5 specular-card">
        <div className="flex items-center gap-1 overflow-x-auto pb-1 sm:pb-0">
          {(['ALL', 'OPEN', 'INVESTIGATING', 'RESOLVED'] as const).map(
            (status) => (
              <button
                key={status}
                onClick={() => setStatusFilter(status)}
                className={cn(
                  'px-3 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap',
                  statusFilter === status
                    ? 'bg-secondary text-foreground border border-border shadow-xs'
                    : 'text-muted-foreground hover:text-foreground hover:bg-accent/40',
                )}
              >
                {status}
              </button>
            ),
          )}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search service, summary..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full rounded-lg bg-secondary/60 border border-border pl-8 pr-3 py-1 text-xs text-foreground placeholder-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary font-sans transition-colors"
          />
        </div>
      </Card>

      {/* Master-Detail Split Layout */}
      {filteredIncidents.length === 0 ? (
        <Card className="p-14 text-center specular-card">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-secondary border border-border/80 text-muted-foreground mb-3">
            <CheckCircle2 className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />
          </div>
          <h4 className="text-sm font-semibold text-foreground">
            {incidents.length === 0
              ? 'No Incidents Recorded'
              : 'No Incidents Matching Filter'}
          </h4>
          <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto leading-relaxed">
            {incidents.length === 0
              ? 'Click "Run Anomaly Scan" or trigger chaos traffic to evaluate service anomalies.'
              : 'Try selecting "ALL" or adjusting your search term.'}
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* LEFT COLUMN: Master Incident Queue */}
          <div className="lg:col-span-5 xl:col-span-4 min-w-0 space-y-2.5">
            <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide px-1 font-sans">
              Active Incident Queue ({filteredIncidents.length})
            </div>

            <ScrollArea className="h-[750px] pr-2">
              <div className="space-y-2.5">
                {filteredIncidents.map((incident) => {
                  const isSelected = activeIncident?.id === incident.id;
                  const isP1 =
                    incident.summary.includes('P1') || incident.errorRate >= 20;

                  return (
                    <div
                      key={incident.id}
                      onClick={() => setSelectedIncidentId(incident.id)}
                      className={cn(
                        'group relative rounded-xl border p-4 transition-all duration-150 cursor-pointer select-none',
                        isSelected
                          ? 'border-primary bg-primary/[0.04] shadow-sm shadow-blue-500/10 specular-card'
                          : 'border-border/80 bg-card hover:bg-accent/40 hover:border-slate-300 dark:hover:border-white/[0.12]',
                      )}
                    >
                      <div className="space-y-2">
                        {/* Header Badge Row */}
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <SeverityBadge severity={isP1 ? 'P1' : 'P2'} />
                            <IncidentStatusBadge status={incident.status} />
                            <span className="font-bold text-foreground text-sm tracking-tight truncate max-w-[140px]">
                              {incident.serviceName}
                            </span>
                          </div>
                          <span className="text-[10px] text-muted-foreground font-mono shrink-0">
                            {timeAgo(incident.createdAt)}
                          </span>
                        </div>

                        {/* Summary preview */}
                        <p className="text-xs text-foreground/80 line-clamp-2 leading-relaxed">
                          {incident.summary}
                        </p>

                        {/* Metric Highlights */}
                        <div className="flex items-center gap-4 text-xs pt-1 border-t border-border/40 font-mono">
                          <div>
                            <span className="text-[10px] text-muted-foreground uppercase">Err: </span>
                            <span className="font-bold text-destructive tabular-nums">
                              {formatPercent(incident.errorRate)}
                            </span>
                          </div>
                          <div>
                            <span className="text-[10px] text-muted-foreground uppercase">P99: </span>
                            <span className="font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                              {formatMs(incident.p99LatencyMs)}
                            </span>
                          </div>
                          {incident.traceId && (
                            <div className="text-[10px] text-muted-foreground truncate max-w-[110px]">
                              Trace: {incident.traceId.slice(0, 8)}...
                            </div>
                          )}
                          {incident.suspectCommitSha && (
                            <div className="flex items-center gap-1 text-[10px] text-purple-400 font-mono">
                              <GitCommit className="h-3 w-3 shrink-0" />
                              <span>{incident.suspectCommitSha.slice(0, 7)}</span>
                            </div>
                          )}
                          {incident.githubIssueNumber && (
                            <div className="flex items-center gap-1 text-[10px] text-slate-400 font-mono">
                              <Github className="h-3 w-3 shrink-0" />
                              <span>#{incident.githubIssueNumber}</span>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </ScrollArea>
          </div>

          {/* RIGHT COLUMN: Rich Post-Mortem & Diagnosis Detail */}
          <div className="lg:col-span-7 xl:col-span-8 min-w-0">
            {activeIncident ? (
              <Card className="p-5 sm:p-6 space-y-5 specular-card overflow-hidden">
                {/* Header */}
                <div className="space-y-3 pb-4 border-b border-border/80">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap min-w-0">
                      <span className="text-lg sm:text-xl font-extrabold tracking-tight text-foreground">
                        {activeIncident.serviceName} Incident
                      </span>
                      <SeverityBadge
                        severity={
                          activeIncident.summary.includes('P1') ||
                          activeIncident.errorRate >= 20
                            ? 'P1'
                            : 'P2'
                        }
                      />
                      <IncidentStatusBadge status={activeIncident.status} />
                    </div>

                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground font-mono">
                      <span>ID:</span>
                      <button
                        onClick={() => copyIncidentId(activeIncident.id)}
                        className="inline-flex items-center gap-1 text-primary hover:underline"
                        title="Copy Incident ID"
                      >
                        <span className="truncate max-w-[180px] sm:max-w-none">{activeIncident.id}</span>
                        {copiedId ? (
                          <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        ) : (
                          <Copy className="h-3 w-3 shrink-0" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-2 flex-wrap">
                    {activeIncident.githubIssueUrl ? (
                      <a
                        href={activeIncident.githubIssueUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#24292e] hover:bg-[#2f363d] text-white border border-white/10 transition-colors shadow-sm"
                      >
                        <Github className="h-3.5 w-3.5" />
                        <span>Issue #{activeIncident.githubIssueNumber}</span>
                        <ExternalLink className="h-3 w-3 opacity-70" />
                      </a>
                    ) : (
                      <Button
                        variant="outline"
                        size="sm"
                        isLoading={isCreatingIssue}
                        onClick={() => handleCreateGithubIssue(activeIncident)}
                        leftIcon={<Github className="h-3.5 w-3.5 text-foreground" />}
                      >
                        {isCreatingIssue ? 'Opening...' : 'Create GitHub Issue'}
                      </Button>
                    )}

                    {activeIncident.traceId && onViewTrace && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => onViewTrace(activeIncident.traceId!)}
                        leftIcon={<Layers className="h-3.5 w-3.5 text-primary" />}
                        rightIcon={<ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground" />}
                      >
                        Inspect Trace
                      </Button>
                    )}

                    <Button
                      variant="outline"
                      size="sm"
                      isLoading={isUpdatingStatus}
                      onClick={() => handleToggleResolve(activeIncident)}
                      leftIcon={
                        activeIncident.status === 'RESOLVED' ? (
                          <RotateCcw className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        )
                      }
                    >
                      {activeIncident.status === 'RESOLVED'
                        ? 'Reopen'
                        : 'Resolve'}
                    </Button>

                    {isAuthenticated && (
                      <Button
                        variant="primary"
                        size="sm"
                        isLoading={isDiagnosing}
                        onClick={() => handleReDiagnose(activeIncident)}
                        leftIcon={<Sparkles className="h-3.5 w-3.5 text-amber-300" />}
                      >
                        {isDiagnosing ? 'Re-Synthesizing...' : 'Re-Diagnose AI'}
                      </Button>
                    )}
                  </div>
                </div>

                {/* Alert Delivery Status Strip */}
                {(activeIncident.alertDispatchedAt ||
                  activeIncident.resolvedAlertDispatchedAt ||
                  activeIncident.alertLastError) && (
                  <div className="flex flex-wrap items-center gap-3 px-3 py-2 rounded-lg bg-secondary/40 border border-border/70 text-[11px]">
                    <Bell className="h-3.5 w-3.5 text-primary shrink-0" />
                    {activeIncident.alertDispatchedAt && (
                      <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                        Alert dispatched {timeAgo(activeIncident.alertDispatchedAt)}
                      </span>
                    )}
                    {activeIncident.resolvedAlertDispatchedAt && (
                      <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                        • Resolution alert sent {timeAgo(activeIncident.resolvedAlertDispatchedAt)}
                      </span>
                    )}
                    {activeIncident.alertLastError && (
                      <span className="text-destructive font-medium">
                        • Delivery warning: {activeIncident.alertLastError}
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
                      {formatPercent(activeIncident.errorRate)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase font-semibold text-muted-foreground">
                      P99 Tail Latency
                    </div>
                    <div className="text-base font-bold text-amber-600 dark:text-amber-400 mt-0.5 tabular-nums">
                      {formatMs(activeIncident.p99LatencyMs)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase font-semibold text-muted-foreground">
                      First Detected
                    </div>
                    <div className="text-xs text-foreground/80 mt-1">
                      {timeAgo(activeIncident.createdAt)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase font-semibold text-muted-foreground">
                      Target Project
                    </div>
                    <div className="text-xs text-primary font-medium mt-1 truncate">
                      {activeIncident.project?.name || 'TracePulse Core'}
                    </div>
                  </div>
                </div>

                {/* Suspect Commit Banner */}
                {activeIncident.suspectCommitSha && (
                  <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-purple-500/10 border border-purple-500/20 text-xs">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-purple-500/20 text-purple-600 dark:text-purple-400 shrink-0">
                        <GitCommit className="h-4 w-4" />
                      </div>
                      <div>
                        <span className="font-semibold text-purple-700 dark:text-purple-300">Correlated Suspect Commit:</span>{' '}
                        <span className="text-foreground font-mono text-[11px] font-bold">
                          {activeIncident.suspectCommitSha.slice(0, 7)}
                        </span>
                        {activeIncident.suspectCommitMessage && (
                          <span className="text-muted-foreground ml-1.5">
                            &quot;{activeIncident.suspectCommitMessage}&quot;
                          </span>
                        )}
                        {activeIncident.suspectCommitAuthor && (
                          <span className="text-purple-600 dark:text-purple-400 ml-1.5 font-medium">
                            by {activeIncident.suspectCommitAuthor}
                          </span>
                        )}
                      </div>
                    </div>
                    {activeIncident.suspectCommitUrl && (
                      <a
                        href={activeIncident.suspectCommitUrl}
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

                {diagnoseError && (
                  <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/30 text-destructive text-xs">
                    {diagnoseError}
                  </div>
                )}

                {/* AI Root Cause Post-Mortem & Interactive Investigator Chat */}
                <div className="rounded-xl border border-border/80 bg-background/60 p-5 min-h-[350px]">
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
                      incident={activeIncident}
                      onMessageCountChange={setChatMessageCount}
                    />
                  ) : (
                    <MarkdownPostMortem
                      content={activeIncident.rootCauseMarkdown || ''}
                    />
                  )}
                </div>
              </Card>
            ) : (
              <Card className="p-16 text-center specular-card">
                <ShieldAlert className="h-8 w-8 text-muted-foreground mx-auto mb-2" />
                <h4 className="text-sm font-semibold text-foreground">
                  Select an Incident to Inspect
                </h4>
                <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
                  Click on an incident in the queue to load the live diagnostic report and remediation steps.
                </p>
              </Card>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
