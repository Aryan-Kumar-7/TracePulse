'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Navbar } from '@/components/layout/Navbar';
import { TraceExplorer } from '@/components/trace/TraceExplorer';
import { TraceExplorerSkeleton } from '@/components/layout/Skeletons';
import { api } from '@/lib/api';

function TracesContent() {
  const searchParams = useSearchParams();
  const traceId = searchParams?.get('id') || searchParams?.get('traceId') || null;
  const [openIncidentsCount, setOpenIncidentsCount] = useState<number>(0);

  useEffect(() => {
    api.getIncidents({ limit: 50 })
      .then((incidents) => {
        const count = incidents.filter(
          (i) => i.status === 'OPEN' || i.status === 'INVESTIGATING',
        ).length;
        setOpenIncidentsCount(count);
      })
      .catch(() => {});
  }, []);

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <Navbar activeTab="traces" openIncidentsCount={openIncidentsCount} />
      <main className="flex-1 p-5 sm:p-7 max-w-7xl mx-auto w-full">
        <TraceExplorer initialTraceId={traceId} />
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
