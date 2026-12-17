'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Navbar } from '@/components/Navbar';

interface Q1Row {
  queuePosition: number;
  cbacId: string;
  patientId: string;
  fullName: string;
  phoneNo: string;
  ageAtAssessment: number;
  sex: string;
  villageName: string;
  cbacScore: number;
  riskBucket: string;
  partBRedFlag: boolean;
  partBSymptomsNotes: string | null;
}

export default function AamQueue1Page() {
  const [queue, setQueue] = useState<Q1Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/queues/screening', { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw new Error('Failed to load Queue 1');
        return r.json();
      })
      .then((d) => setQueue(d.queue ?? []))
      .catch((err) => {
        if (err?.name !== 'AbortError') setError('Could not load screening queue');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  return (
    <>
      <Navbar />
      <main className="max-w-6xl mx-auto p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-bold">Queue 1: Screening List ({queue.length})</h1>
          <Link href="/aam" className="text-sm underline text-blue-600">Back</Link>
        </div>

        {error && <div role="alert" className="p-3 bg-red-50 border border-red-300 text-red-700 text-sm rounded">{error}</div>}

        <div className="bg-white border rounded overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b">
              <tr>
                <th className="p-3">#</th>
                <th className="p-3">Patient</th>
                <th className="p-3">Age / Sex</th>
                <th className="p-3">Village</th>
                <th className="p-3">CBAC Score</th>
                <th className="p-3">Red Flag</th>
                <th className="p-3">Action</th>
              </tr>
            </thead>
            <tbody>
              {queue.map((r) => (
                <tr key={r.cbacId} className="border-b last:border-0">
                  <td className="p-3 font-bold">{r.queuePosition}</td>
                  <td className="p-3 font-medium">
                    {r.fullName}
                    <div className="text-xs text-slate-500">{r.phoneNo}</div>
                  </td>
                  <td className="p-3">{r.ageAtAssessment} / {r.sex}</td>
                  <td className="p-3">{r.villageName}</td>
                  <td className="p-3">
                    {r.cbacScore}/10 ({r.riskBucket})
                  </td>
                  <td className="p-3">
                    {r.partBRedFlag ? (
                      <span className="text-red-700 font-semibold">
                        YES{r.partBSymptomsNotes ? `: ${r.partBSymptomsNotes}` : ''}
                      </span>
                    ) : 'No'}
                  </td>
                  <td className="p-3 whitespace-nowrap">
                    <div className="flex gap-1.5">
                      <a href={`tel:${r.phoneNo}`} className="border border-green-600 text-green-700 px-2.5 py-1 rounded text-xs">
                        Call
                      </a>
                      <Link
                        href={`/aam/screen/${r.patientId}?cbacId=${r.cbacId}`}
                        className="bg-blue-600 text-white px-3 py-1 rounded text-xs"
                      >
                        Screen
                      </Link>
                    </div>
                  </td>
                </tr>
              ))}
              {queue.length === 0 && (
                <tr>
                  <td colSpan={7} className="p-4 text-slate-500">
                    {loading ? 'Loading queue...' : 'No patients waiting in Queue 1'}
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
