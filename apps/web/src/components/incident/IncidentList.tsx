'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  CheckCircle2,
  GitCommit,
  Github,
  Play,
  Search,
  ShieldAlert,
} from 'lucide-react';
import type { Incident } from '@/lib/types';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { cn, formatMs, formatPercent, timeAgo } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { IncidentStatusBadge, SeverityBadge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useToast } from '@/components/ui/Toast';
import {
  IncidentDetailPanel,
  resolveIncidentSeverity,
} from './IncidentDetailPanel';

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
  const { activeProject } = useAuth();
  const { toast } = useToast();
  const searchParams = useSearchParams();
  const urlIncidentId = searchParams?.get('id') || searchParams?.get('incidentId');
  const urlServiceName = searchParams?.get('serviceName') || '';

  const [selectedIncidentId, setSelectedIncidentId] = useState<string | null>(
    () => urlIncidentId || (incidents.length > 0 ? incidents[0].id : null),
  );
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState(urlServiceName);
  const [isScanning, setIsScanning] = useState(false);
  const [scanMessage, setScanMessage] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);

  const prevProjectIdRef = useRef<string | undefined>(activeProject?.id);

  // Reset queue state on project switch
  useEffect(() => {
    if (
      prevProjectIdRef.current !== undefined &&
      prevProjectIdRef.current !== activeProject?.id
    ) {
      setSelectedIncidentId(null);
      setStatusFilter('ALL');
      setSearchQuery('');
      setScanMessage(null);
      setScanError(null);
    }
    prevProjectIdRef.current = activeProject?.id;
  }, [activeProject?.id]);

  useEffect(() => {
    if (urlIncidentId && incidents.some((i) => i.id === urlIncidentId)) {
      setSelectedIncidentId(urlIncidentId);
    } else if (
      (!selectedIncidentId || !incidents.some((i) => i.id === selectedIncidentId)) &&
      incidents.length > 0
    ) {
      setSelectedIncidentId(incidents[0].id);
    }
  }, [urlIncidentId, incidents, selectedIncidentId]);

  useEffect(() => {
    if (urlServiceName) {
      setSearchQuery(urlServiceName);
    }
  }, [urlServiceName]);

  const handleRunScan = async () => {
    try {
      setIsScanning(true);
      setScanMessage(null);
      setScanError(null);
      const res = await api.triggerAnomalyCheck(activeProject?.id);
      const msg = `Scan complete: Evaluated ${res.evaluatedServices} service${res.evaluatedServices === 1 ? '' : 's'}. ${res.anomaliesBreached} anomal${res.anomaliesBreached === 1 ? 'y' : 'ies'} breached.`;
      setScanMessage(msg);
      toast({ variant: 'success', title: 'Anomaly scan complete', description: msg });
      onRefresh?.();
    } catch (err: any) {
      setScanError(err?.message || 'Failed to execute anomaly check.');
    } finally {
      setIsScanning(false);
    }
  };

  const filteredIncidents = useMemo(() => {
    return incidents.filter((inc) => {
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
  }, [incidents, statusFilter, searchQuery]);

  // Select active incident strictly from filtered results so filter state matches detail view
  const activeIncident = useMemo(() => {
    if (filteredIncidents.length === 0) return null;
    return (
      filteredIncidents.find((i) => i.id === selectedIncidentId) ||
      filteredIncidents[0]
    );
  }, [filteredIncidents, selectedIncidentId]);

  return (
    <div className="space-y-5">
      {/* Header and Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-foreground tracking-tight flex items-center gap-2.5">
            <ShieldAlert className="h-5 w-5 text-destructive shrink-0" />
            Incident Center
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Automated anomaly-triggered outages, critical failure paths, and Gemini-synthesized
            post-mortems
          </p>
        </div>

        <Button
          type="button"
          variant="primary"
          size="sm"
          isLoading={isScanning}
          onClick={handleRunScan}
          leftIcon={<Play className="h-3.5 w-3.5 fill-current" />}
        >
          {isScanning ? 'Evaluating...' : 'Run Anomaly Scan'}
        </Button>
      </div>

      {scanMessage && (
        <Card className="p-3 bg-primary/10 border-primary/20 text-xs text-primary flex items-center justify-between gap-2">
          <span>{scanMessage}</span>
          <button
            type="button"
            onClick={() => setScanMessage(null)}
            className="text-primary hover:text-foreground font-semibold"
            aria-label="Dismiss scan message"
          >
            ✕
          </button>
        </Card>
      )}

      {scanError && (
        <Card
          role="alert"
          className="p-3 bg-destructive/10 border-destructive/30 text-xs text-destructive flex items-center justify-between gap-2"
        >
          <span>{scanError}</span>
          <button
            type="button"
            onClick={() => setScanError(null)}
            className="hover:opacity-75 font-semibold"
            aria-label="Dismiss error"
          >
            ✕
          </button>
        </Card>
      )}

      {/* Filter and Search Bar */}
      <Card className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-2.5 specular-card">
        <div className="flex items-center gap-1 overflow-x-auto pb-1 sm:pb-0">
          {(['ALL', 'OPEN', 'INVESTIGATING', 'RESOLVED'] as const).map((status) => (
            <button
              type="button"
              key={status}
              onClick={() => setStatusFilter(status)}
              className={cn(
                'px-3 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap',
                statusFilter === status
                  ? 'bg-secondary text-foreground border border-border shadow-sm'
                  : 'text-muted-foreground hover:text-foreground hover:bg-accent/40',
              )}
            >
              {status}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
          <input
            type="text"
            placeholder="Search service, summary..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full rounded-lg bg-secondary/60 border border-border pl-8 pr-3 py-1 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary font-sans transition-colors"
          />
        </div>
      </Card>

      {/* Master-Detail Split Layout */}
      {filteredIncidents.length === 0 ? (
        <Card className="p-14 text-center specular-card">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-secondary border border-border/80 text-muted-foreground mb-3">
            <CheckCircle2 className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />
          </div>
          <h2 className="text-sm font-semibold text-foreground">
            {incidents.length === 0 ? 'No Incidents Recorded' : 'No Incidents Matching Filter'}
          </h2>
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

            <ScrollArea className="max-h-[420px] lg:max-h-[calc(100vh-14rem)] pr-2">
              <div className="space-y-2.5">
                {filteredIncidents.map((incident) => {
                  const isSelected = activeIncident?.id === incident.id;
                  const severity = resolveIncidentSeverity(incident);

                  return (
                    <button
                      type="button"
                      key={incident.id}
                      onClick={() => setSelectedIncidentId(incident.id)}
                      className={cn(
                        'w-full text-left group relative rounded-xl border p-4 transition-all duration-150 cursor-pointer select-none',
                        isSelected
                          ? 'border-primary bg-primary/[0.04] shadow-sm shadow-primary/10 specular-card'
                          : 'border-border/80 bg-card hover:bg-accent/40 hover:border-foreground/20',
                      )}
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                            <SeverityBadge severity={severity} />
                            <IncidentStatusBadge status={incident.status} />
                            <span className="font-bold text-foreground text-sm tracking-tight truncate max-w-[140px]">
                              {incident.serviceName}
                            </span>
                          </div>
                          <span className="text-[10px] text-muted-foreground font-mono shrink-0">
                            {timeAgo(incident.createdAt)}
                          </span>
                        </div>

                        <p className="text-xs text-foreground/80 line-clamp-2 leading-relaxed">
                          {incident.summary}
                        </p>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs pt-1 border-t border-border/40 font-mono">
                          <div>
                            <span className="text-[10px] text-muted-foreground uppercase">
                              Err:{' '}
                            </span>
                            <span className="font-bold text-destructive tabular-nums">
                              {formatPercent(incident.errorRate)}
                            </span>
                          </div>
                          <div>
                            <span className="text-[10px] text-muted-foreground uppercase">
                              P99:{' '}
                            </span>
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
                            <div className="flex items-center gap-1 text-[10px] text-purple-700 dark:text-purple-400 font-mono">
                              <GitCommit className="h-3 w-3 shrink-0" />
                              <span>{incident.suspectCommitSha.slice(0, 7)}</span>
                            </div>
                          )}
                          {incident.githubIssueNumber && (
                            <div className="flex items-center gap-1 text-[10px] text-muted-foreground font-mono">
                              <Github className="h-3 w-3 shrink-0" />
                              <span>#{incident.githubIssueNumber}</span>
                            </div>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </ScrollArea>
          </div>

          {/* RIGHT COLUMN: Rich Post-Mortem & Diagnosis Detail */}
          <div className="lg:col-span-7 xl:col-span-8 min-w-0">
            {activeIncident ? (
              <Card className="p-5 sm:p-6 specular-card overflow-hidden">
                <IncidentDetailPanel
                  incident={activeIncident}
                  onViewTrace={onViewTrace}
                  onIncidentUpdated={() => onRefresh?.()}
                />
              </Card>
            ) : (
              <Card className="p-16 text-center specular-card">
                <ShieldAlert className="h-8 w-8 text-muted-foreground mx-auto mb-2" />
                <h4 className="text-sm font-semibold text-foreground">
                  Select an Incident to Inspect
                </h4>
                <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
                  Click on an incident in the queue to load the live diagnostic report and
                  remediation steps.
                </p>
              </Card>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
