'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Navbar } from '@/components/Navbar';

export default function AamPage() {
  const [facilityName, setFacilityName] = useState('');
  const [q1Count, setQ1Count] = useState(0);
  const [stage2Count, setStage2Count] = useState(0);
  const [tier5Count, setTier5Count] = useState(0);
  const [dueCount, setDueCount] = useState(0);
  const [day61Count, setDay61Count] = useState(0);

  useEffect(() => {
    Promise.all([
      fetch('/api/catchment/meta').then((r) => r.json()),
      fetch('/api/queues/screening').then((r) => r.json()),
      fetch('/api/labs').then((r) => (r.ok ? r.json() : {})).catch(() => ({})) as Promise<{ pendingStage2?: unknown[]; preventiveTier5?: unknown[] }>,
      fetch('/api/queues/followup').then((r) => (r.ok ? r.json() : {})).catch(() => ({})) as Promise<{ upcoming_due?: unknown[]; overdue_61_90?: unknown[] }>,
    ]).then(([meta, q1, labs, q3]) => {
      setFacilityName(meta.facility?.name ?? 'AAM Facility');
      setQ1Count(q1.total ?? 0);
      setStage2Count((labs.pendingStage2 ?? []).length);
      setTier5Count((labs.preventiveTier5 ?? []).length);
      setDueCount((q3.upcoming_due ?? []).length);
      setDay61Count((q3.overdue_61_90 ?? []).length);
    });
  }, []);

  return (
    <div>
      <Navbar />
      <main className="max-w-5xl mx-auto p-6 space-y-6">
        <div>
          <h1 className="text-xl font-bold">AAM Clinical Desk</h1>
          <p className="text-sm text-slate-600">{facilityName}</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
          <Link href="/aam/queue-1" className="bg-white border p-5 rounded hover:border-blue-400">
            <div className="text-xs text-slate-500">Queue 1</div>
            <div className="text-lg font-bold mt-1">Priority Screening</div>
            <div className="text-slate-600 mt-2">{q1Count} patients waiting</div>
          </Link>

          <Link href="/aam/stage2-glucose" className="bg-white border p-5 rounded hover:border-blue-400">
            <div className="text-xs text-slate-500">Stage-2 &amp; Tier 5</div>
            <div className="text-lg font-bold mt-1">Morning FBS / PPBS</div>
            <div className="text-slate-600 mt-2">
              {stage2Count} pending · {tier5Count} tier 5
            </div>
          </Link>

          <Link href="/aam/followups" className="bg-white border p-5 rounded hover:border-blue-400">
            <div className="text-xs text-slate-500">Queue 3</div>
            <div className="text-lg font-bold mt-1">30-Day Followups</div>
            <div className="text-slate-600 mt-2">
              {dueCount} due · {day61Count} day 61-90
            </div>
          </Link>
        </div>
      </main>
    </div>
  );
}
