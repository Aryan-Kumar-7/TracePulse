'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Navbar } from '@/components/layout/Navbar';
import { IncidentList } from '@/components/incident/IncidentList';
import { IncidentListSkeleton } from '@/components/layout/Skeletons';
import { api } from '@/lib/api';
import type { Incident } from '@/lib/types';

function IncidentsContent() {
  const router = useRouter();
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const fetchIncidents = async () => {
    try {
      setIsLoading(true);
      const data = await api.getIncidents({ limit: 50 });
      setIncidents(data);
    } catch (err) {
      console.error('Failed to fetch incidents:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchIncidents();
  }, []);

  const handleViewTrace = (traceId: string) => {
    router.push(`/traces?id=${encodeURIComponent(traceId)}`);
  };

  const openIncidentsCount = incidents.filter(
    (i) => i.status === 'OPEN' || i.status === 'INVESTIGATING',
  ).length;

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <Navbar
        activeTab="incidents"
        onRefresh={fetchIncidents}
        openIncidentsCount={openIncidentsCount}
      />
      <main className="flex-1 p-5 sm:p-7 max-w-7xl mx-auto w-full">
        {isLoading ? (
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
