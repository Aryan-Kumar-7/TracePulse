'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Code,
  Copy,
  Database,
  Globe,
  Layers,
  Server,
  Terminal,
  Zap,
} from 'lucide-react';
import type { SpanTreeNode, CriticalFailurePath } from '@/lib/types';
import { formatDateTime, formatMs, cn } from '@/lib/utils';
import { Drawer } from '@/components/ui/Drawer';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';

export interface SpanDrawerProps {
  span: SpanTreeNode | null;
  traceDurationMs: number;
  criticalPath?: CriticalFailurePath | null;
  isOpen: boolean;
  onClose: () => void;
}

export function SpanDrawer({
  span,
  traceDurationMs,
  criticalPath,
  isOpen,
  onClose,
}: SpanDrawerProps) {
  const [activeTab, setActiveTab] = useState<'overview' | 'attributes' | 'events' | 'raw'>('overview');
  const [attrFilter, setAttrFilter] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setActiveTab('overview');
    setAttrFilter('');
    setCopied(false);
  }, [span?.spanId]);

  if (!span) return null;

  const isRootCause = criticalPath?.rootFailingSpan?.spanId === span.spanId;
  const isOnCriticalPath =
    criticalPath?.path?.some((p) => p.spanId === span.spanId) ?? false;
  const isError = span.statusCode === 'ERROR' || span.isFailing;
  const isSlow = span.durationMs > 500;

  const durationPct =
    traceDurationMs > 0
      ? Math.min((span.durationMs / traceDurationMs) * 100, 100).toFixed(1)
      : '0';

  const attributesList = Object.entries(span.attributes || {}).filter(
    ([k, v]) => {
      if (!attrFilter.trim()) return true;
      const q = attrFilter.toLowerCase();
      return k.toLowerCase().includes(q) || String(v).toLowerCase().includes(q);
    },
  );

  const copyJson = () => {
    navigator.clipboard.writeText(JSON.stringify(span, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      width="xl"
      title={
        <div className="flex items-center gap-2.5">
          <div
            className={cn(
              'flex h-8 w-8 items-center justify-center rounded-lg border text-foreground',
              isError
                ? 'bg-destructive/20 border-destructive/40 text-destructive'
                : isSlow
                  ? 'bg-amber-500/20 border-amber-500/40 text-amber-700 dark:text-amber-400'
                  : 'bg-primary/20 border-primary/40 text-primary',
            )}
          >
            <Layers className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-foreground tracking-tight truncate max-w-sm">
                {span.name}
              </span>
              <span
                className={cn(
                  'px-1.5 py-0.5 rounded text-[10px] font-mono font-bold uppercase border',
                  isError
                    ? 'bg-destructive/20 text-destructive border-destructive/30'
                    : 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border-emerald-500/30',
                )}
              >
                {span.statusCode}
              </span>
            </div>
            <p className="text-xs text-muted-foreground font-mono mt-0.5">
              Service: <span className="text-primary font-semibold">{span.serviceName}</span>
            </p>
          </div>
        </div>
      }
    >
      <div className="space-y-5">
        {/* Critical Failure Path Alert Banner */}
        {isRootCause && (
          <div className="p-3.5 rounded-xl bg-destructive/15 border border-destructive/40 text-destructive text-xs flex items-start gap-2.5">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold">Identified Root Cause Failure Span</span>
              <p className="mt-0.5 text-foreground/80 leading-relaxed">
                This span initiated the cascading failure across downstream services.
                {criticalPath?.failureType && ` Classification: ${criticalPath.failureType}.`}
              </p>
            </div>
          </div>
        )}

        {!isRootCause && isOnCriticalPath && (
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>This span is on the critical failure propagation path.</span>
          </div>
        )}

        {/* Tab Controls */}
        <div className="flex items-center gap-1 border-b border-border/80 pb-2">
          {(
            [
              { id: 'overview', label: 'Overview' },
              { id: 'attributes', label: `Attributes (${Object.keys(span.attributes || {}).length})` },
              { id: 'events', label: `Events (${span.events?.length || 0})` },
              { id: 'raw', label: 'Raw JSON' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                'px-3 py-1 rounded-md text-xs font-medium transition-colors',
                activeTab === tab.id
                  ? 'bg-secondary text-foreground border border-border shadow-sm'
                  : 'text-muted-foreground hover:text-foreground hover:bg-accent/40',
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* TAB 1: OVERVIEW */}
        {activeTab === 'overview' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 text-xs">
              <Card className="p-3 space-y-1">
                <span className="text-muted-foreground uppercase font-semibold text-[10px] font-mono">
                  Duration
                </span>
                <div className="text-sm font-mono font-bold text-foreground tabular-nums">
                  {formatMs(span.durationMs)}
                </div>
                <div className="text-[11px] text-muted-foreground">
                  {durationPct}% of total trace
                </div>
              </Card>

              <Card className="p-3 space-y-1">
                <span className="text-muted-foreground uppercase font-semibold text-[10px] font-mono">
                  Span Kind
                </span>
                <div className="text-sm font-mono font-bold text-foreground">
                  {span.kind || 'INTERNAL'}
                </div>
                <div className="text-[11px] text-muted-foreground">
                  Tree Depth: Level {span.depth}
                </div>
              </Card>

              <Card className="p-3 space-y-1">
                <span className="text-muted-foreground uppercase font-semibold text-[10px] font-mono">
                  Span ID
                </span>
                <div className="text-xs font-mono text-foreground mt-1 truncate select-all">
                  {span.spanId}
                </div>
              </Card>

              <Card className="p-3 space-y-1">
                <span className="text-muted-foreground uppercase font-semibold text-[10px] font-mono">
                  Parent Span ID
                </span>
                <div className="text-xs font-mono text-foreground mt-1 truncate select-all">
                  {span.parentSpanId || 'None (Root Span)'}
                </div>
              </Card>
            </div>

            {/* Error Message if present */}
            {(span.statusMessage || span.attributes['exception.message']) && (
              <Card className="p-3.5 border-destructive/40 bg-destructive/10 text-xs">
                <span className="font-semibold text-destructive uppercase tracking-wider text-[10px] font-mono">
                  Error Message / Exception:
                </span>
                <pre className="mt-1 font-mono text-xs text-destructive whitespace-pre-wrap break-all leading-relaxed">
                  {span.statusMessage || span.attributes['exception.message']}
                </pre>
              </Card>
            )}

            {/* Key Attributes Quick Glance */}
            <div className="space-y-2 pt-2">
              <span className="text-xs font-semibold uppercase text-muted-foreground tracking-wider font-mono text-[10px]">
                Key Telemetry Attributes
              </span>
              <Card className="divide-y divide-border/60 overflow-hidden text-xs">
                {span.attributes['http.method'] && (
                  <div className="flex justify-between p-2.5">
                    <span className="text-muted-foreground">HTTP Method & Route</span>
                    <span className="font-mono text-primary font-medium">
                      {span.attributes['http.method']} {span.attributes['http.route'] || span.attributes['http.url']}
                    </span>
                  </div>
                )}
                {span.attributes['http.status_code'] && (
                  <div className="flex justify-between p-2.5">
                    <span className="text-muted-foreground">HTTP Status Code</span>
                    <span className="font-mono text-destructive font-bold">
                      {span.attributes['http.status_code']}
                    </span>
                  </div>
                )}
                {span.attributes['db.system'] && (
                  <div className="flex justify-between p-2.5">
                    <span className="text-muted-foreground">Database System</span>
                    <span className="font-mono text-telemetry-purple font-medium">
                      {span.attributes['db.system']} ({span.attributes['db.name'] || 'db'})
                    </span>
                  </div>
                )}
                {span.attributes['db.statement'] && (
                  <div className="p-2.5">
                    <span className="text-muted-foreground block mb-1">SQL Statement</span>
                    <code className="font-mono text-[11px] text-amber-800 dark:text-amber-300 bg-secondary/80 p-2 rounded block whitespace-pre-wrap break-all border border-border/80">
                      {span.attributes['db.statement']}
                    </code>
                  </div>
                )}
                {span.attributes['host.name'] && (
                  <div className="flex justify-between p-2.5">
                    <span className="text-muted-foreground">Host / Pod</span>
                    <span className="font-mono text-foreground">
                      {span.attributes['host.name']}
                    </span>
                  </div>
                )}
              </Card>
            </div>
          </div>
        )}

        {/* TAB 2: ATTRIBUTES */}
        {activeTab === 'attributes' && (
          <div className="space-y-3">
            <input
              type="text"
              placeholder="Filter attributes by key or value..."
              value={attrFilter}
              onChange={(e) => setAttrFilter(e.target.value)}
              className="w-full rounded-lg bg-card border border-border px-3 py-1.5 text-xs text-foreground placeholder-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary font-mono transition-colors"
            />

            <ScrollArea className="h-[450px] rounded-xl border border-border bg-card">
              <div className="divide-y divide-border/60 text-xs">
                {attributesList.length === 0 ? (
                  <div className="p-6 text-center text-muted-foreground">
                    No attributes found matching filter.
                  </div>
                ) : (
                  attributesList.map(([key, val]) => (
                    <div
                      key={key}
                      className="p-3 flex flex-col sm:flex-row sm:items-start justify-between gap-2 hover:bg-accent/40 transition-colors"
                    >
                      <span className="font-mono text-primary font-medium select-all">
                        {key}
                      </span>
                      <span className="font-mono text-foreground/90 select-all break-all sm:text-right max-w-sm">
                        {String(val)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </ScrollArea>
          </div>
        )}

        {/* TAB 3: EVENTS */}
        {activeTab === 'events' && (
          <div className="space-y-3">
            {!span.events || span.events.length === 0 ? (
              <div className="p-8 text-center text-muted-foreground text-xs italic">
                No telemetry events or exceptions recorded on this span.
              </div>
            ) : (
              span.events.map((ev, i) => (
                <Card key={i} className="p-4 text-xs space-y-2">
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span className="font-semibold text-destructive flex items-center gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      {ev.name}
                    </span>
                    <span className="font-mono text-[10px]">
                      {ev.time}
                    </span>
                  </div>
                  {ev.attributes && (
                    <div className="mt-2 space-y-1">
                      {Object.entries(ev.attributes).map(([k, v]) => (
                        <div key={k} className="flex gap-2">
                          <span className="font-mono text-muted-foreground">{k}:</span>
                          <span className="font-mono text-foreground break-all">
                            {String(v)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              ))
            )}
          </div>
        )}

        {/* TAB 4: RAW JSON */}
        {activeTab === 'raw' && (
          <div className="relative">
            <Button
              variant="outline"
              size="xs"
              onClick={copyJson}
              className="absolute right-3 top-3 z-10"
              leftIcon={
                copied ? (
                  <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Copy className="h-3 w-3 text-muted-foreground" />
                )
              }
            >
              {copied ? 'Copied' : 'Copy JSON'}
            </Button>
            <ScrollArea className="h-[480px] rounded-xl border border-border bg-card">
              <pre className="p-4 text-xs font-mono text-foreground/90 leading-relaxed">
                {JSON.stringify(span, null, 2)}
              </pre>
            </ScrollArea>
          </div>
        )}
      </div>
    </Drawer>
  );
}
