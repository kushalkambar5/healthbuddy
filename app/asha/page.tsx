'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Navbar } from '@/components/Navbar';

interface VillageStat {
  villageId: string;
  villageName: string;
  workersCount: number;
  registeredPeopleCount: number;
  activeCareCount: number;
}

interface AshaSummary {
  stats: VillageStat[];
  facilityName: string;
  q1Count: number;
  taskCount: number;
}

export default function AshaPage() {
  const [summary, setSummary] = useState<AshaSummary>({
    stats: [],
    facilityName: '',
    q1Count: 0,
    taskCount: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      fetch('/api/catchment/meta', { signal: controller.signal }).then((r) => {
        if (!r.ok) throw new Error('Failed to load catchment info');
        return r.json();
      }),
      fetch('/api/queues/screening', { signal: controller.signal }).then((r) => {
        if (!r.ok) throw new Error('Failed to load screening queue');
        return r.json();
      }),
      fetch('/api/dropout-tasks?status=OPEN', { signal: controller.signal })
        .then((r) => (r.ok ? r.json() : { tasks: [] }))
        .catch(() => ({ tasks: [] })),
    ])
      .then(([meta, q1, tasks]) => {
        setSummary({
          stats: meta.villageStats ?? [],
          facilityName: meta.facility?.name ?? '',
          q1Count: q1.total ?? 0,
          taskCount: (tasks.tasks ?? []).length,
        });
      })
      .catch((err) => {
        if (err?.name !== 'AbortError') setError('Could not load dashboard summary');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  let totalReg = 0;
  let totalActive = 0;
  for (const v of summary.stats) {
    totalReg += v.registeredPeopleCount ?? 0;
    totalActive += v.activeCareCount ?? 0;
  }

  return (
    <>
      <Navbar />
      <main className="max-w-5xl mx-auto p-6 space-y-6">
        <div>
          <h1 className="text-xl font-bold">ASHA Dashboard</h1>
          <p className="text-sm text-slate-600">{summary.facilityName || 'Assigned AAM'}</p>
        </div>

        {error && <div role="alert" className="p-3 bg-red-50 border border-red-300 text-red-700 text-sm rounded">{error}</div>}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white border p-4 rounded">
            <div className="text-xs text-slate-500">Registered Adults</div>
            <div className="text-2xl font-bold mt-1">{totalReg}</div>
          </div>
          <div className="bg-white border p-4 rounded">
            <div className="text-xs text-slate-500">Queue 1 Waiting</div>
            <div className="text-2xl font-bold mt-1">{summary.q1Count}</div>
          </div>
          <div className="bg-white border p-4 rounded">
            <div className="text-xs text-slate-500">Open Followup Tasks</div>
            <div className="text-2xl font-bold mt-1">{loading ? '...' : summary.taskCount}</div>
          </div>
        </div>

        <div className="flex flex-wrap gap-3 text-sm">
          <Link href="/asha/register" className="bg-blue-600 text-white px-4 py-2 rounded">
            Register Patient + CBAC
          </Link>
          <Link href="/asha/tasks" className="border bg-white px-4 py-2 rounded">
            Open Tasks ({summary.taskCount})
          </Link>
          <Link href="/asha/households" className="border bg-white px-4 py-2 rounded">
            Households ({totalActive} Active Care)
          </Link>
        </div>

        <div className="bg-white border rounded overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b">
              <tr>
                <th className="p-3">Village</th>
                <th className="p-3">Workers</th>
                <th className="p-3">Registered</th>
                <th className="p-3">Active Care</th>
              </tr>
            </thead>
            <tbody>
              {summary.stats.map((v) => (
                <tr key={v.villageId} className="border-b last:border-0">
                  <td className="p-3 font-medium">{v.villageName}</td>
                  <td className="p-3">{v.workersCount}</td>
                  <td className="p-3">{v.registeredPeopleCount}</td>
                  <td className="p-3">{v.activeCareCount}</td>
                </tr>
              ))}
              {summary.stats.length === 0 && (
                <tr>
                  <td colSpan={4} className="p-3 text-slate-500">
                    {loading ? 'Loading...' : 'No villages assigned'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </main>
    </>
  );
}
