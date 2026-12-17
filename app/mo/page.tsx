'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Navbar } from '@/components/Navbar';

interface Queue2Row {
  referralId: string;
  referralCode: string;
  patientId: string;
  fullName: string;
  age: number;
  sex: string;
  phoneNo: string;
  villageName: string;
  fromFacilityName: string;
  urgencyTier: number;
  reason: string;
  slaDueAt: string;
  status: string;
  latestScreening: { finalSbp: number; finalDbp: number; rbsMgDl: number } | null;
  latestLab: { fbsMgDl: number | null; ppbsMgDl: number | null; hba1cPct: string | null } | null;
}

export default function MoPage() {
  const [queue, setQueue] = useState<Queue2Row[]>([]);
  const [counts, setCounts] = useState({ tier1: 0, tier2: 0, tier3: 0, tier4: 0, tier5: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/queues/diagnosis', { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw new Error('Failed to load Queue 2');
        return r.json();
      })
      .then((d) => {
        setQueue(d.queue ?? []);
        if (d.counts) setCounts(d.counts);
      })
      .catch((err) => {
        if (err?.name !== 'AbortError') setError('Could not load diagnosis queue');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  return (
    <>
      <Navbar />
      <main className="max-w-6xl mx-auto p-6 space-y-5">
        <div className="flex flex-wrap justify-between items-center gap-2">
          <h1 className="text-xl font-bold">MO Queue 2: Diagnosis &amp; Treatment</h1>
          <div className="flex gap-2 text-sm">
            <Link href="/mo/escalations" className="border bg-white px-3 py-1.5 rounded">Escalations</Link>
            <Link href="/mo/defaulters" className="border bg-white px-3 py-1.5 rounded">Defaulters &amp; Analytics</Link>
          </div>
        </div>

        {error && <div role="alert" className="p-3 bg-red-50 border border-red-300 text-red-700 text-sm rounded">{error}</div>}

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-sm">
          <div className="bg-white border p-3 rounded">
            <div className="text-xs text-red-800">Tier 1 Emergency</div>
            <div className="text-xl font-bold">{counts.tier1}</div>
          </div>
          <div className="bg-white border p-3 rounded">
            <div className="text-xs text-amber-800">Tier 2 Urgent</div>
            <div className="text-xl font-bold">{counts.tier2}</div>
          </div>
          <div className="bg-white border p-3 rounded">
            <div className="text-xs text-orange-800">Tier 3 DM</div>
            <div className="text-xl font-bold">{counts.tier3}</div>
          </div>
          <div className="bg-white border p-3 rounded">
            <div className="text-xs text-sky-800">Tier 4 Standard</div>
            <div className="text-xl font-bold">{counts.tier4}</div>
          </div>
          <div className="bg-white border p-3 rounded">
            <div className="text-xs text-slate-600">Tier 5 (At AAM)</div>
            <div className="text-xl font-bold">{counts.tier5}</div>
          </div>
        </div>

        <div className="bg-white border rounded overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b">
              <tr>
                <th className="p-3">Tier</th>
                <th className="p-3">Patient</th>
                <th className="p-3">Village / Source</th>
                <th className="p-3">Vitals / Labs</th>
                <th className="p-3">Reason</th>
                <th className="p-3">SLA</th>
                <th className="p-3">Action</th>
              </tr>
            </thead>
            <tbody>
              {queue.map((r) => (
                <tr key={r.referralId} className="border-b last:border-0">
                  <td className="p-3 font-bold">
                    T{r.urgencyTier}
                    {r.status === 'OVERDUE' && <div className="text-xs text-red-600">OVERDUE</div>}
                  </td>
                  <td className="p-3 font-medium">
                    {r.fullName} ({r.age}y {r.sex})
                    <div className="text-xs text-slate-500">{r.phoneNo} · {r.referralCode}</div>
                  </td>
                  <td className="p-3">
                    {r.villageName}
                    <div className="text-xs text-slate-500">{r.fromFacilityName}</div>
                  </td>
                  <td className="p-3 text-xs">
                    {r.latestScreening && <div>BP {r.latestScreening.finalSbp}/{r.latestScreening.finalDbp} · RBS {r.latestScreening.rbsMgDl}</div>}
                    {r.latestLab && <div>FBS {r.latestLab.fbsMgDl ?? '-'} / PPBS {r.latestLab.ppbsMgDl ?? '-'}</div>}
                  </td>
                  <td className="p-3 max-w-xs">{r.reason}</td>
                  <td className="p-3 text-xs">{new Date(r.slaDueAt).toLocaleDateString()}</td>
                  <td className="p-3 whitespace-nowrap">
                    <div className="flex gap-1.5">
                      <a href={`tel:${r.phoneNo}`} className="border border-green-600 text-green-700 px-2.5 py-1 rounded text-xs">
                        Call
                      </a>
                      <Link
                        href={`/mo/patients/${r.patientId}?referralId=${r.referralId}`}
                        className="bg-blue-600 text-white px-3 py-1 rounded text-xs"
                      >
                        Open Chart
                      </Link>
                    </div>
                  </td>
                </tr>
              ))}
              {queue.length === 0 && (
                <tr>
                  <td colSpan={7} className="p-4 text-slate-500">
                    {loading ? 'Loading Queue 2...' : 'No patients in MO Queue 2'}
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
