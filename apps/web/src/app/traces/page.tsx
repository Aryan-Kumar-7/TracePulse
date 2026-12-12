'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Navbar } from '@/components/layout/Navbar';
import { TraceExplorer } from '@/components/trace/TraceExplorer';
import { TraceExplorerSkeleton } from '@/components/layout/Skeletons';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

function TracesContent() {
  const searchParams = useSearchParams();
  const { activeProject, isLoading: authLoading } = useAuth();
  const traceId = searchParams?.get('id') || searchParams?.get('traceId') || null;
  const [openIncidentsCount, setOpenIncidentsCount] = useState<number>(0);

  useEffect(() => {
    if (authLoading) return;
    api.getIncidents({ projectId: activeProject?.id, limit: 50 })
      .then((incidents) => {
        const count = incidents.filter(
          (i) => i.status === 'OPEN' || i.status === 'INVESTIGATING',
        ).length;
        setOpenIncidentsCount(count);
      })
      .catch(() => {});
  }, [activeProject?.id, authLoading]);

  return (
    <div className="flex flex-col bg-background text-foreground">
      <main className="flex-1 p-5 sm:p-7 max-w-7xl mx-auto w-full">
        <TraceExplorer initialTraceId={traceId} projectId={activeProject?.id} />
      </main>
    </div>
  );
}

export default function TracesPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-background text-foreground">
          <header className="h-14 border-b border-border/80 bg-background/80" />
          <main className="p-5 sm:p-7 max-w-7xl mx-auto w-full">
            <TraceExplorerSkeleton />
          </main>
        </div>
      }
    >
      <TracesContent />
    </Suspense>
  );
}
