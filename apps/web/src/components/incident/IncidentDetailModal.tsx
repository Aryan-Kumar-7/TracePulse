'use client';

import React from 'react';
import { AlertTriangle } from 'lucide-react';
import type { Incident } from '@/lib/types';
import { Modal } from '@/components/ui/Modal';
import { IncidentStatusBadge, SeverityBadge } from '@/components/ui/Badge';
import {
  IncidentDetailPanel,
  resolveIncidentSeverity,
} from './IncidentDetailPanel';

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
  if (!incident) return null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      maxWidth="4xl"
      title={
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-destructive/20 border border-destructive/30 text-destructive shrink-0">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-base sm:text-lg font-bold text-foreground tracking-tight">
                {incident.serviceName} Incident Report
              </span>
              <SeverityBadge severity={resolveIncidentSeverity(incident)} />
              <IncidentStatusBadge status={incident.status} />
            </div>
            <p className="text-xs text-muted-foreground mt-0.5 font-mono truncate">
              ID: {incident.id}
            </p>
          </div>
        </div>
      }
    >
      <IncidentDetailPanel
        incident={incident}
        showHeader={false}
        onViewTrace={onViewTrace}
        onBeforeNavigateTrace={onClose}
        onIncidentUpdated={onIncidentUpdated}
      />
    </Modal>
  );
}
