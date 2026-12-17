'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Navbar } from '@/components/Navbar';

interface EscalationRow {
  visitId: string;
  patientId: string;
  fullName: string;
  age: number;
  phoneNo: string;
  villageName: string;
  sbp: number;
  dbp: number;
  glucoseType: string | null;
  glucoseValueMgDl: number | null;
  bpControlStatus: string | null;
  glucoseControlStatus: string | null;
  sideEffectsReported: boolean;
  hasRedFlagSymptoms: boolean;
  medicationAdherence: string;
  additionalDetails: string | null;
}

export default function MoEscalationsPage() {
  const [rows, setRows] = useState<EscalationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/queues/followup', { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw new Error('Failed to load escalations');
        return r.json();
      })
      .then((d) => setRows(d.mo_escalations ?? []))
      .catch((err) => {
        if (err?.name !== 'AbortError') setError('Could not load escalations');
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
        <div className="flex justify-between items-center">
          <h1 className="text-xl font-bold">MO Escalations ({rows.length})</h1>
          <Link href="/mo" className="text-sm underline text-blue-600">Back to Queue 2</Link>
        </div>

        {error && <div role="alert" className="p-3 bg-red-50 border border-red-300 text-red-700 text-sm rounded">{error}</div>}

        <div className="bg-white border rounded overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b">
              <tr>
                <th className="p-3">Patient</th>
                <th className="p-3">Village</th>
                <th className="p-3">BP</th>
                <th className="p-3">Glucose</th>
                <th className="p-3">Flags / Notes</th>
                <th className="p-3">Action</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((e) => (
                <tr key={e.visitId} className="border-b last:border-0">
                  <td className="p-3 font-medium">
                    {e.fullName} ({e.age}y)
                    <div className="text-xs text-slate-500">{e.phoneNo}</div>
                  </td>
                  <td className="p-3">{e.villageName}</td>
                  <td className="p-3">{e.sbp}/{e.dbp} ({e.bpControlStatus})</td>
                  <td className="p-3">
                    {e.glucoseType ? `${e.glucoseType} ${e.glucoseValueMgDl} (${e.glucoseControlStatus})` : '-'}
                  </td>
                  <td className="p-3 text-xs">
                    <div>Adherence: {e.medicationAdherence}</div>
                    {e.sideEffectsReported && <div className="text-red-700">Side effects reported</div>}
                    {e.hasRedFlagSymptoms && <div className="text-red-700">Red flag symptoms</div>}
                    {e.additionalDetails && <div className="text-slate-600">{e.additionalDetails}</div>}
                  </td>
                  <td className="p-3 whitespace-nowrap">
                    <div className="flex gap-1.5">
                      <a href={`tel:${e.phoneNo}`} className="border border-green-600 text-green-700 px-2.5 py-1 rounded text-xs">
                        Call
                      </a>
                      <Link href={`/mo/patients/${e.patientId}?from=escalations`} className="bg-blue-600 text-white px-3 py-1 rounded text-xs">
                        Review
                      </Link>
                    </div>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-4 text-slate-500">
                    {loading ? 'Loading...' : 'No MO escalations right now'}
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
