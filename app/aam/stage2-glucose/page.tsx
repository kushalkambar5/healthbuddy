'use client';

import { useEffect, useState } from 'react';
import { LabModal } from '@/components/LabModal';
import { Navbar } from '@/components/Navbar';

interface PendingStage2Row {
  patientId: string;
  fullName: string;
  age: number;
  sex: string;
  phoneNo: string;
  villageName: string;
  latestScreening: { finalSbp: number; finalDbp: number; rbsMgDl: number } | null;
  openReferral: { id: string; referralCode: string; urgencyTier: number; status: string } | null;
}

interface PreventiveRow {
  patientId: string;
  fullName: string;
  age: number;
  sex: string;
  phoneNo: string;
  villageName: string;
  latestScreening: { finalSbp: number; finalDbp: number; rbsMgDl: number } | null;
  latestLab: { glucoseClassification?: { label: string } } | null;
}

export default function AamStage2GlucosePage() {
  const [pending, setPending] = useState<PendingStage2Row[]>([]);
  const [tier5, setTier5] = useState<PreventiveRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [selected, setSelected] = useState<{
    patient: { id: string; fullName: string; age: number; sex: string };
    referralId?: string | null;
  } | null>(null);

  function loadData() {
    setLoading(true);
    setError('');
    fetch('/api/labs')
      .then((r) => {
        if (!r.ok) throw new Error('Failed to load labs');
        return r.json();
      })
      .then((d) => {
        setPending(d.pendingStage2 ?? []);
        setTier5(d.preventiveTier5 ?? []);
      })
      .catch(() => setError('Could not load Stage-2 list'))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/labs', { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw new Error('Failed to load labs');
        return r.json();
      })
      .then((d) => {
        setPending(d.pendingStage2 ?? []);
        setTier5(d.preventiveTier5 ?? []);
      })
      .catch((err) => {
        if (err?.name !== 'AbortError') setError('Could not load Stage-2 list');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  return (
    <>
      <Navbar />
      <main className="max-w-6xl mx-auto p-6 space-y-6">
        <h1 className="text-xl font-bold">Stage-2 Morning FBS/PPBS &amp; Tier 5 Preventive</h1>

        {error && <div role="alert" className="p-3 bg-red-50 border border-red-300 text-red-700 text-sm rounded">{error}</div>}
        {msg && <div className="p-3 bg-green-50 border border-green-300 text-green-900 text-sm rounded">{msg}</div>}

        <section className="space-y-2">
          <h2 className="font-bold text-base">Pending Stage-2 Glucose ({pending.length})</h2>
          <div className="bg-white border rounded overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b">
                <tr>
                  <th className="p-3">Patient</th>
                  <th className="p-3">Village</th>
                  <th className="p-3">Day-1 BP / RBS</th>
                  <th className="p-3">Referral</th>
                  <th className="p-3">Action</th>
                </tr>
              </thead>
              <tbody>
                {pending.map((p) => (
                  <tr key={p.patientId} className="border-b last:border-0">
                    <td className="p-3 font-medium">
                      {p.fullName} ({p.age}y {p.sex})
                      <div className="text-xs text-slate-500">{p.phoneNo}</div>
                    </td>
                    <td className="p-3">{p.villageName}</td>
                    <td className="p-3">
                      {p.latestScreening
                        ? `${p.latestScreening.finalSbp}/${p.latestScreening.finalDbp} · RBS ${p.latestScreening.rbsMgDl}`
                        : '-'}
                    </td>
                    <td className="p-3">
                      {p.openReferral ? `${p.openReferral.referralCode} (T${p.openReferral.urgencyTier})` : '-'}
                    </td>
                    <td className="p-3 whitespace-nowrap">
                      <div className="flex gap-1.5">
                        <a href={`tel:${p.phoneNo}`} className="border border-green-600 text-green-700 px-2.5 py-1 rounded text-xs">
                          Call
                        </a>
                        <button
                          type="button"
                          onClick={() => setSelected({
                            patient: { id: p.patientId, fullName: p.fullName, age: p.age, sex: p.sex },
                            referralId: p.openReferral?.id ?? null,
                          })}
                          className="bg-blue-600 text-white px-3 py-1 rounded text-xs"
                        >
                          Enter Labs
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {pending.length === 0 && (
                  <tr>
                    <td colSpan={5} className="p-4 text-slate-500">
                      {loading ? 'Loading...' : 'No pending Stage-2 glucose cases'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="space-y-2">
          <h2 className="font-bold text-base">Tier 5 Preventive / Pre-Disease ({tier5.length})</h2>
          <div className="bg-white border rounded overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b">
                <tr>
                  <th className="p-3">Patient</th>
                  <th className="p-3">Village</th>
                  <th className="p-3">Screening</th>
                  <th className="p-3">Lab Note</th>
                  <th className="p-3">Call</th>
                </tr>
              </thead>
              <tbody>
                {tier5.map((p) => (
                  <tr key={p.patientId} className="border-b last:border-0">
                    <td className="p-3 font-medium">
                      {p.fullName} ({p.age}y)
                      <div className="text-xs text-slate-500">{p.phoneNo}</div>
                    </td>
                    <td className="p-3">{p.villageName}</td>
                    <td className="p-3">
                      {p.latestScreening ? `${p.latestScreening.finalSbp}/${p.latestScreening.finalDbp} · RBS ${p.latestScreening.rbsMgDl}` : '-'}
                    </td>
                    <td className="p-3">{p.latestLab?.glucoseClassification?.label ?? 'Prehypertension counselling'}</td>
                    <td className="p-3">
                      <a href={`tel:${p.phoneNo}`} className="border border-green-600 text-green-700 px-2.5 py-1 rounded text-xs">
                        Call
                      </a>
                    </td>
                  </tr>
                ))}
                {tier5.length === 0 && (
                  <tr>
                    <td colSpan={5} className="p-4 text-slate-500">None</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>

      {selected && (
        <LabModal
          patient={selected.patient}
          referralId={selected.referralId}
          mode="glucose"
          onClose={() => setSelected(null)}
          onSaved={(res) => {
            setSelected(null);
            setMsg(res.routingOutcome?.reason || res.glucoseClassification?.label || 'Lab saved');
            loadData();
          }}
        />
      )}
    </>
  );
}
