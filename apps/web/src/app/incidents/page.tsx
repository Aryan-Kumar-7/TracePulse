'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { IncidentList } from '@/components/incident/IncidentList';
import { IncidentListSkeleton } from '@/components/layout/Skeletons';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import type { Incident } from '@/lib/types';

function IncidentsContent() {
  const router = useRouter();
  const { activeProject, isLoading: authLoading } = useAuth();
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const fetchIncidents = useCallback(async () => {
    if (authLoading) return;
    if (!activeProject?.id) {
      setIncidents([]);
      setIsLoading(false);
      return;
    }

    try {
      setIsLoading(true);
      const data = await api.getIncidents({
        projectId: activeProject.id,
        limit: 50,
      });
      setIncidents(data);
    } catch (err) {
      console.error('Failed to fetch incidents:', err);
    } finally {
      setIsLoading(false);
    }
  }, [authLoading, activeProject?.id]);

  useEffect(() => {
    fetchIncidents();
  }, [fetchIncidents]);

  const handleViewTrace = (traceId: string) => {
    router.push(`/traces?id=${encodeURIComponent(traceId)}`);
  };

  return (
    <div className="flex flex-col bg-background text-foreground">
      <main className="flex-1 p-5 sm:p-7 max-w-7xl mx-auto w-full">
        {isLoading || authLoading ? (
          <IncidentListSkeleton />
        ) : (
          <IncidentList
            incidents={incidents}
            onRefresh={fetchIncidents}
            onViewTrace={handleViewTrace}
          />
        )}
      </main>
    </div>
  );
}

export default function IncidentsPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-background text-foreground">
          <header className="h-14 border-b border-border/80 bg-background/80" />
          <main className="p-5 sm:p-7 max-w-7xl mx-auto w-full">
            <IncidentListSkeleton />
          </main>
        </div>
      }
    >
      <IncidentsContent />
    </Suspense>
  );
}
