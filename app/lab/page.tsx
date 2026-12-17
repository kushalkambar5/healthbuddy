'use client';

import { useEffect, useState } from 'react';
import { LabModal } from '@/components/LabModal';
import { Navbar } from '@/components/Navbar';

interface PendingLab {
  patientId: string;
  fullName: string;
  age: number;
  sex: string;
  phoneNo: string;
  villageName: string;
  latestScreening: { finalSbp: number; finalDbp: number; rbsMgDl: number } | null;
  openReferral: { id: string; referralCode: string; urgencyTier: number } | null;
}

interface OrganItem {
  patientId: string;
  fullName: string;
  age: number;
  sex: string;
  phoneNo: string;
  villageName: string;
  surveillance: { kidneyDue: boolean; eyesDue: boolean; heartDue: boolean; footDue: boolean };
}

interface RecentLab {
  id: string;
  patientName: string;
  phoneNo: string;
  villageName: string;
  fbsMgDl: number | null;
  ppbsMgDl: number | null;
  hba1cPct: string | null;
  serumCreatinineMgDl: string | null;
  testedAt: string;
  glucoseClassification: { label: string };
}

export default function LabPage() {
  const [tab, setTab] = useState<'stage2' | 'organ' | 'recent'>('stage2');
  const [pending, setPending] = useState<PendingLab[]>([]);
  const [organ, setOrgan] = useState<OrganItem[]>([]);
  const [recent, setRecent] = useState<RecentLab[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [activeLab, setActiveLab] = useState<{
    patient: { id: string; fullName: string; age: number; sex: string };
    referralId?: string | null;
    mode: 'glucose' | 'organ';
  } | null>(null);

  function loadLabs() {
    setLoading(true);
    setError('');
    fetch('/api/labs')
      .then((r) => {
        if (!r.ok) throw new Error('Failed to load labs');
        return r.json();
      })
      .then((d) => {
        setPending(d.pendingStage2 ?? []);
        setOrgan(d.organWorkupPending ?? []);
        setRecent(d.recentLabs ?? []);
      })
      .catch(() => setError('Could not load lab worklists'))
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
        setOrgan(d.organWorkupPending ?? []);
        setRecent(d.recentLabs ?? []);
      })
      .catch((err) => {
        if (err?.name !== 'AbortError') setError('Could not load lab worklists');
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
        <h1 className="text-xl font-bold">PHC Lab Desk</h1>

        {error && <div role="alert" className="p-3 bg-red-50 border border-red-300 text-red-700 text-sm rounded">{error}</div>}
        {msg && <div className="p-3 bg-green-50 border border-green-300 text-green-900 text-sm rounded">{msg}</div>}

        <div className="flex flex-wrap gap-2 text-sm">
          <button type="button" aria-pressed={tab === 'stage2'} onClick={() => setTab('stage2')} className={`px-3 py-1.5 rounded border ${tab === 'stage2' ? 'bg-blue-600 text-white border-blue-600' : 'bg-white'}`}>
            Stage-2 Pending ({pending.length})
          </button>
          <button type="button" aria-pressed={tab === 'organ'} onClick={() => setTab('organ')} className={`px-3 py-1.5 rounded border ${tab === 'organ' ? 'bg-blue-600 text-white border-blue-600' : 'bg-white'}`}>
            Organ Workup ({organ.length})
          </button>
          <button type="button" aria-pressed={tab === 'recent'} onClick={() => setTab('recent')} className={`px-3 py-1.5 rounded border ${tab === 'recent' ? 'bg-blue-600 text-white border-blue-600' : 'bg-white'}`}>
            Recent Labs ({recent.length})
          </button>
        </div>

        {tab === 'stage2' && (
          <div className="bg-white border rounded overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b">
                <tr>
                  <th className="p-3">Patient</th>
                  <th className="p-3">Village</th>
                  <th className="p-3">Screening</th>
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
                    <td className="p-3">{p.latestScreening ? `${p.latestScreening.finalSbp}/${p.latestScreening.finalDbp} · RBS ${p.latestScreening.rbsMgDl}` : '-'}</td>
                    <td className="p-3">{p.openReferral ? `${p.openReferral.referralCode} (T${p.openReferral.urgencyTier})` : '-'}</td>
                    <td className="p-3 whitespace-nowrap">
                      <div className="flex gap-1.5">
                        <a href={`tel:${p.phoneNo}`} className="border border-green-600 text-green-700 px-2.5 py-1 rounded text-xs">
                          Call
                        </a>
                        <button
                          type="button"
                          onClick={() => setActiveLab({
                            patient: { id: p.patientId, fullName: p.fullName, age: p.age, sex: p.sex },
                            referralId: p.openReferral?.id ?? null,
                            mode: 'glucose',
                          })}
                          className="bg-blue-600 text-white px-3 py-1 rounded text-xs"
                        >
                          Enter Lab
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {pending.length === 0 && (
                  <tr>
                    <td colSpan={5} className="p-4 text-slate-500">{loading ? 'Loading...' : 'None pending'}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'organ' && (
          <div className="bg-white border rounded overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b">
                <tr>
                  <th className="p-3">Patient</th>
                  <th className="p-3">Village</th>
                  <th className="p-3">Due Checks</th>
                  <th className="p-3">Action</th>
                </tr>
              </thead>
              <tbody>
                {organ.map((o) => {
                  const due = [
                    o.surveillance.kidneyDue && 'Kidney',
                    o.surveillance.eyesDue && 'Eyes',
                    o.surveillance.heartDue && 'Heart',
                    o.surveillance.footDue && 'Foot',
                  ].filter(Boolean).join(', ');
                  return (
                    <tr key={o.patientId} className="border-b last:border-0">
                      <td className="p-3 font-medium">
                        {o.fullName} ({o.age}y)
                        <div className="text-xs text-slate-500">{o.phoneNo}</div>
                      </td>
                      <td className="p-3">{o.villageName}</td>
                      <td className="p-3">{due}</td>
                      <td className="p-3 whitespace-nowrap">
                        <div className="flex gap-1.5">
                          <a href={`tel:${o.phoneNo}`} className="border border-green-600 text-green-700 px-2.5 py-1 rounded text-xs">
                            Call
                          </a>
                          <button
                            type="button"
                            onClick={() => setActiveLab({
                              patient: { id: o.patientId, fullName: o.fullName, age: o.age, sex: o.sex },
                              mode: 'organ',
                            })}
                            className="bg-blue-600 text-white px-3 py-1 rounded text-xs"
                          >
                            Update Workup
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {organ.length === 0 && (
                  <tr>
                    <td colSpan={4} className="p-4 text-slate-500">None due</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'recent' && (
          <div className="bg-white border rounded overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b">
                <tr>
                  <th className="p-3">Patient</th>
                  <th className="p-3">Village</th>
                  <th className="p-3">FBS / PPBS / HbA1c</th>
                  <th className="p-3">Creatinine</th>
                  <th className="p-3">Result</th>
                  <th className="p-3">Call</th>
                </tr>
              </thead>
              <tbody>
                {recent.map((r) => (
                  <tr key={r.id} className="border-b last:border-0">
                    <td className="p-3 font-medium">
                      {r.patientName}
                      {r.phoneNo && <div className="text-xs text-slate-500">{r.phoneNo}</div>}
                    </td>
                    <td className="p-3">{r.villageName}</td>
                    <td className="p-3">{r.fbsMgDl ?? '-'} / {r.ppbsMgDl ?? '-'} / {r.hba1cPct ?? '-'}</td>
                    <td className="p-3">{r.serumCreatinineMgDl ?? '-'}</td>
                    <td className="p-3">{r.glucoseClassification?.label}</td>
                    <td className="p-3">
                      {r.phoneNo && (
                        <a href={`tel:${r.phoneNo}`} className="border border-green-600 text-green-700 px-2.5 py-1 rounded text-xs">
                          Call
                        </a>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>

      {activeLab && (
        <LabModal
          patient={activeLab.patient}
          referralId={activeLab.referralId}
          mode={activeLab.mode}
          onClose={() => setActiveLab(null)}
          onSaved={(res) => {
            setActiveLab(null);
            setMsg(res.routingOutcome?.reason || res.glucoseClassification?.label || 'Lab saved');
            loadLabs();
          }}
        />
      )}
    </>
  );
}
