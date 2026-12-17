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

export default function AshaPage() {
  const [stats, setStats] = useState<VillageStat[]>([]);
  const [facilityName, setFacilityName] = useState('');
  const [q1Count, setQ1Count] = useState(0);
  const [taskCount, setTaskCount] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch('/api/catchment/meta').then((r) => r.json()),
      fetch('/api/queues/screening').then((r) => r.json()),
      fetch('/api/dropout-tasks?status=OPEN').then((r) => (r.ok ? r.json() : { tasks: [] })).catch(() => ({ tasks: [] })),
    ])
      .then(([meta, q1, tasks]) => {
        if (!active) return;
        setStats(meta.villageStats ?? []);
        setFacilityName(meta.facility?.name ?? '');
        setQ1Count(q1.total ?? 0);
        setTaskCount((tasks.tasks ?? []).length);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  let totalReg = 0;
  let totalActive = 0;
  for (const v of stats) {
    totalReg += v.registeredPeopleCount ?? 0;
    totalActive += v.activeCareCount ?? 0;
  }

  return (
    <div>
      <Navbar />
      <main className="max-w-5xl mx-auto p-6 space-y-6">
        <div>
          <h1 className="text-xl font-bold">ASHA Dashboard</h1>
          <p className="text-sm text-slate-600">{facilityName || 'Assigned AAM'}</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white border p-4 rounded">
            <div className="text-xs text-slate-500">Registered Adults</div>
            <div className="text-2xl font-bold mt-1">{totalReg}</div>
          </div>
          <div className="bg-white border p-4 rounded">
            <div className="text-xs text-slate-500">Queue 1 Waiting</div>
            <div className="text-2xl font-bold mt-1">{q1Count}</div>
          </div>
          <div className="bg-white border p-4 rounded">
            <div className="text-xs text-slate-500">Open Followup Tasks</div>
            <div className="text-2xl font-bold mt-1">{loading ? '...' : taskCount}</div>
          </div>
        </div>

        <div className="flex flex-wrap gap-3 text-sm">
          <Link href="/asha/register" className="bg-blue-600 text-white px-4 py-2 rounded">
            Register Patient + CBAC
          </Link>
          <Link href="/asha/tasks" className="border bg-white px-4 py-2 rounded">
            Open Tasks ({taskCount})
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
              {stats.map((v) => (
                <tr key={v.villageId} className="border-b last:border-0">
                  <td className="p-3 font-medium">{v.villageName}</td>
                  <td className="p-3">{v.workersCount}</td>
                  <td className="p-3">{v.registeredPeopleCount}</td>
                  <td className="p-3">{v.activeCareCount}</td>
                </tr>
              ))}
              {stats.length === 0 && (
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
    </div>
  );
}
