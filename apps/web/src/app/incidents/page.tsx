'use client';

import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle } from 'lucide-react';
import { IncidentList } from '@/components/incident/IncidentList';
import { IncidentListSkeleton } from '@/components/layout/Skeletons';
import { Button } from '@/components/ui/Button';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import type { Incident } from '@/lib/types';

function IncidentsContent() {
  const router = useRouter();
  const { activeProject, isLoading: authLoading } = useAuth();
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const requestSeqRef = useRef(0);
  const prevProjectIdRef = useRef<string | undefined>(activeProject?.id);

  const fetchIncidents = useCallback(async () => {
    if (authLoading) return;
    const seq = ++requestSeqRef.current;

    if (!activeProject?.id) {
      setIncidents([]);
      setFetchError(null);
      setIsLoading(false);
      return;
    }

    try {
      setIsLoading(true);
      setFetchError(null);
      const data = await api.getIncidents({
        projectId: activeProject.id,
        limit: 50,
      });
      if (requestSeqRef.current !== seq) return;
      setIncidents(data);
    } catch (err: any) {
      if (requestSeqRef.current !== seq) return;
      setFetchError(err?.message || 'Failed to load incidents from the TracePulse API.');
    } finally {
      if (requestSeqRef.current === seq) {
        setIsLoading(false);
      }
    }
  }, [authLoading, activeProject?.id]);

  useEffect(() => {
    if (
      prevProjectIdRef.current !== undefined &&
      prevProjectIdRef.current !== activeProject?.id
    ) {
      setIncidents([]);
      setFetchError(null);
      setIsLoading(true);
    }
    prevProjectIdRef.current = activeProject?.id;
  }, [activeProject?.id]);

  useEffect(() => {
    fetchIncidents();
  }, [fetchIncidents]);

  const handleViewTrace = (traceId: string) => {
    router.push(`/traces?id=${encodeURIComponent(traceId)}`);
  };

  return (
    <div className="flex flex-col bg-background text-foreground">
      <div className="flex-1 p-5 sm:p-7 max-w-7xl mx-auto w-full space-y-5">
        {fetchError && (
          <div
            role="alert"
            className="rounded-xl border border-destructive/40 bg-destructive/10 p-3.5 text-xs text-destructive flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{fetchError}</span>
            </div>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={fetchIncidents}
              className="border-destructive/30 text-destructive hover:bg-destructive/15 shrink-0"
            >
              Retry
            </Button>
          </div>
        )}

        {isLoading || authLoading ? (
          <IncidentListSkeleton />
        ) : (
          <IncidentList
            incidents={incidents}
            onRefresh={fetchIncidents}
            onViewTrace={handleViewTrace}
          />
        )}
      </div>
    </div>
  );
}

export default function IncidentsPage() {
  return (
    <Suspense
      fallback={
        <div className="p-5 sm:p-7 max-w-7xl mx-auto w-full">
          <IncidentListSkeleton />
        </div>
      }
    >
      <IncidentsContent />
    </Suspense>
  );
}
