'use client';

import { useEffect, useState } from 'react';
import { Navbar } from '@/components/Navbar';
import type { MedicationItem } from '@/lib/clinical/rules';

interface PatientMeData {
  patient: {
    fullName: string;
    age: number;
    sex: string;
    phoneNo: string;
    abhaId: string | null;
    villageName: string;
    careStatus: string;
  };
  overallControlStatus: string;
  activePlan: {
    bpTargetSbp: number;
    bpTargetDbp: number;
    medications: MedicationItem[];
    nextFollowupDueDate: string;
  } | null;
  daysUntilNextVisit: number | null;
  trendPoints: { ts: number; dateLabel: string; sbp: number | null; dbp: number | null; glucose: number | null }[];
  contacts: {
    aamFacility: { name: string; address: string | null } | null;
    phcFacility: { name: string; address: string | null } | null;
    assignedAsha: { fullName: string; phoneNo: string } | null;
  };
  timeline: { id: string; type: string; date: string; summary: string }[];
}

export default function PatientPage() {
  const [data, setData] = useState<PatientMeData | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/patient/me', { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw new Error('Failed to load card');
        return r.json();
      })
      .then((d: PatientMeData) => setData(d))
      .catch((err) => {
        if (err?.name !== 'AbortError') setError('Could not load health card');
      });
    return () => controller.abort();
  }, []);

  if (error) {
    return (
      <>
        <Navbar />
        <main className="max-w-4xl mx-auto p-6">
          <div role="alert" className="p-3 bg-red-50 border border-red-300 text-red-700 text-sm rounded">{error}</div>
        </main>
      </>
    );
  }

  if (!data) {
    return (
      <>
        <Navbar />
        <main className="p-6 text-sm">Loading health card...</main>
      </>
    );
  }

  const pt = data.patient;

  return (
    <>
      <Navbar />
      <main className="max-w-4xl mx-auto p-6 space-y-5 text-sm">
        <div>
          <h1 className="text-xl font-bold">My Health Card: {pt.fullName}</h1>
          <p className="text-slate-600">{pt.age}y {pt.sex} · {pt.villageName} · {pt.careStatus}</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="bg-white border p-4 rounded">
            <div className="text-xs text-slate-500">Control Status</div>
            <div className="text-lg font-bold mt-1">{data.overallControlStatus}</div>
          </div>
          <div className="bg-white border p-4 rounded">
            <div className="text-xs text-slate-500">Next Checkup</div>
            <div className="text-lg font-bold mt-1">
              {data.activePlan ? data.activePlan.nextFollowupDueDate : 'Not scheduled'}
              {data.daysUntilNextVisit !== null && (
                <span className="text-xs font-normal text-slate-600 ml-2">({data.daysUntilNextVisit} days)</span>
              )}
            </div>
          </div>
        </div>

        <div className="bg-white border p-4 rounded space-y-2">
          <h2 className="font-bold">Active Medicines</h2>
          {data.activePlan ? (
            <table className="w-full text-left text-xs">
              <thead className="border-b bg-slate-50">
                <tr>
                  <th className="p-2">Medicine</th>
                  <th className="p-2">Dose</th>
                  <th className="p-2">Schedule</th>
                </tr>
              </thead>
              <tbody>
                {data.activePlan.medications.map((m, i) => (
                  <tr key={i} className="border-b last:border-0">
                    <td className="p-2 font-medium">{m.drug}</td>
                    <td className="p-2">{m.dose}</td>
                    <td className="p-2">{m.freq}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="text-slate-500 text-xs">No active prescription</div>
          )}
        </div>

        <div className="bg-white border p-4 rounded space-y-2">
          <h2 className="font-bold">Past Readings</h2>
          <table className="w-full text-left text-xs">
            <thead className="border-b bg-slate-50">
              <tr>
                <th className="p-2">Date</th>
                <th className="p-2">BP</th>
                <th className="p-2">Glucose</th>
              </tr>
            </thead>
            <tbody>
              {data.trendPoints.map((p, i) => (
                <tr key={i} className="border-b last:border-0">
                  <td className="p-2">{p.dateLabel}</td>
                  <td className="p-2">{p.sbp && p.dbp ? `${p.sbp}/${p.dbp}` : '-'}</td>
                  <td className="p-2">{p.glucose ?? '-'}</td>
                </tr>
              ))}
              {data.trendPoints.length === 0 && (
                <tr>
                  <td colSpan={3} className="p-2 text-slate-500">No readings yet</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="bg-white border p-4 rounded space-y-1 text-xs">
          <h2 className="font-bold text-sm mb-1">Care Contacts</h2>
          {data.contacts.assignedAsha && (
            <div className="flex flex-wrap items-center gap-2">
              <span>ASHA: {data.contacts.assignedAsha.fullName} ({data.contacts.assignedAsha.phoneNo})</span>
              <a href={`tel:${data.contacts.assignedAsha.phoneNo}`} className="border border-green-600 text-green-700 px-2 py-0.5 rounded">
                Call ASHA
              </a>
            </div>
          )}
          {data.contacts.aamFacility && <div>AAM: {data.contacts.aamFacility.name}</div>}
          {data.contacts.phcFacility && <div>PHC: {data.contacts.phcFacility.name}</div>}
        </div>

        <div className="bg-white border p-4 rounded space-y-2">
          <h2 className="font-bold">Timeline</h2>
          <div className="space-y-1.5 text-xs">
            {data.timeline.map((t) => (
              <div key={t.id} className="border-b pb-1 last:border-0">
                <span className="font-medium">{t.type}</span> ({t.date.slice(0, 10)}): {t.summary}
              </div>
            ))}
          </div>
        </div>
      </main>
    </>
  );
}
