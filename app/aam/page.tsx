'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Navbar } from '@/components/Navbar';

interface AamSummary {
  facilityName: string;
  q1Count: number;
  stage2Count: number;
  tier5Count: number;
  dueCount: number;
  day61Count: number;
}

export default function AamPage() {
  const [summary, setSummary] = useState<AamSummary>({
    facilityName: '',
    q1Count: 0,
    stage2Count: 0,
    tier5Count: 0,
    dueCount: 0,
    day61Count: 0,
  });
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      fetch('/api/catchment/meta', { signal: controller.signal }).then((r) => {
        if (!r.ok) throw new Error('Failed to load facility info');
        return r.json();
      }),
      fetch('/api/queues/screening', { signal: controller.signal }).then((r) => {
        if (!r.ok) throw new Error('Failed to load screening queue');
        return r.json();
      }),
      fetch('/api/labs', { signal: controller.signal })
        .then((r) => (r.ok ? r.json() : {}))
        .catch(() => ({})) as Promise<{ pendingStage2?: unknown[]; preventiveTier5?: unknown[] }>,
      fetch('/api/queues/followup', { signal: controller.signal })
        .then((r) => (r.ok ? r.json() : {}))
        .catch(() => ({})) as Promise<{ upcoming_due?: unknown[]; overdue_61_90?: unknown[] }>,
    ])
      .then(([meta, q1, labs, q3]) => {
        setSummary({
          facilityName: meta.facility?.name ?? 'AAM Facility',
          q1Count: q1.total ?? 0,
          stage2Count: (labs.pendingStage2 ?? []).length,
          tier5Count: (labs.preventiveTier5 ?? []).length,
          dueCount: (q3.upcoming_due ?? []).length,
          day61Count: (q3.overdue_61_90 ?? []).length,
        });
      })
      .catch((err) => {
        if (err?.name !== 'AbortError') setError('Could not load desk summary');
      });
    return () => controller.abort();
  }, []);

  return (
    <>
      <Navbar />
      <main className="max-w-5xl mx-auto p-6 space-y-6">
        <div>
          <h1 className="text-xl font-bold">AAM Clinical Desk</h1>
          <p className="text-sm text-slate-600">{summary.facilityName}</p>
        </div>

        {error && <div role="alert" className="p-3 bg-red-50 border border-red-300 text-red-700 text-sm rounded">{error}</div>}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
          <Link href="/aam/queue-1" className="bg-white border p-5 rounded hover:border-blue-400">
            <div className="text-xs text-slate-500">Queue 1</div>
            <div className="text-lg font-bold mt-1">Priority Screening</div>
            <div className="text-slate-600 mt-2">{summary.q1Count} patients waiting</div>
          </Link>

          <Link href="/aam/stage2-glucose" className="bg-white border p-5 rounded hover:border-blue-400">
            <div className="text-xs text-slate-500">Stage-2 &amp; Tier 5</div>
            <div className="text-lg font-bold mt-1">Morning FBS / PPBS</div>
            <div className="text-slate-600 mt-2">
              {summary.stage2Count} pending · {summary.tier5Count} tier 5
            </div>
          </Link>

          <Link href="/aam/followups" className="bg-white border p-5 rounded hover:border-blue-400">
            <div className="text-xs text-slate-500">Queue 3</div>
            <div className="text-lg font-bold mt-1">30-Day Followups</div>
            <div className="text-slate-600 mt-2">
              {summary.dueCount} due · {summary.day61Count} day 61-90
            </div>
          </Link>
        </div>
      </main>
    </>
  );
}
