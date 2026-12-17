'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Navbar } from '@/components/Navbar';
import { IHCI_NPNCD_PROTOCOLS, type MedicationItem } from '@/lib/clinical/rules';

interface PatientChartData {
  patient: {
    id: string;
    fullName: string;
    age: number;
    sex: string;
    phoneNo: string;
    villageName: string;
    careStatus: string;
    hasHypertension: boolean;
    hasDiabetes: boolean;
  };
  initialScreenings: { id: string; finalSbp: number; finalDbp: number; rbsMgDl: number; screenedAt: string }[];
  labConfirmations: { id: string; fbsMgDl: number | null; ppbsMgDl: number | null; hba1cPct: string | null; testedAt: string }[];
  followupVisits: { id: string; sbp: number; dbp: number; glucoseType: string | null; glucoseValueMgDl: number | null; medicationAdherence: string; visitedAt: string }[];
  activeTreatmentPlan: {
    diagnosisHtn: boolean;
    diagnosisDm: boolean;
    bpTargetSbp: number;
    bpTargetDbp: number;
    medications: MedicationItem[];
    refillDays: number;
    nextFollowupDueDate: string;
  } | null;
  annualSurveillance: { kidneyDue: boolean; eyesDue: boolean; heartDue: boolean; footDue: boolean };
}

const BACK_TARGETS: Record<string, { href: string; label: string }> = {
  escalations: { href: '/mo/escalations', label: 'Back to Escalations' },
  defaulters: { href: '/mo/defaulters', label: 'Back to Defaulters' },
};

const DEFAULT_BACK = { href: '/mo', label: 'Back to Queue 2' };

function MoPatientChart() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const patientId = params.id;
  const referralId = searchParams.get('referralId');
  const back = BACK_TARGETS[searchParams.get('from') ?? ''] ?? DEFAULT_BACK;

  const [data, setData] = useState<PatientChartData | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [form, setForm] = useState({
    diagHtn: true,
    diagDm: false,
    targetBp: '140/90' as '140/90' | '130/80',
    refillDays: 30 as 15 | 30 | 60 | 90,
    notes: '',
  });
  const [meds, setMeds] = useState<MedicationItem[]>([{ drug: 'Amlodipine', dose: '5 mg', freq: 'OD (Morning)' }]);
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const submittingRef = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/patients/${patientId}`, { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw new Error('Failed to load chart');
        return r.json();
      })
      .then((d: PatientChartData) => {
        setData(d);
        if (d.activeTreatmentPlan) {
          const plan = d.activeTreatmentPlan;
          setForm((prev) => ({
            ...prev,
            diagHtn: plan.diagnosisHtn,
            diagDm: plan.diagnosisDm,
            targetBp: plan.bpTargetSbp === 130 ? '130/80' : '140/90',
            refillDays: plan.refillDays as 15 | 30 | 60 | 90,
          }));
          if (plan.medications?.length > 0) setMeds(plan.medications);
        }
      })
      .catch((error) => {
        if (error?.name !== 'AbortError') setLoadErr('Could not load patient chart');
      });
    return () => controller.abort();
  }, [patientId]);

  function applyPreset(id: string) {
    const p = IHCI_NPNCD_PROTOCOLS.find((x) => x.id === id);
    if (!p) return;
    setForm((prev) => ({
      ...prev,
      diagHtn: p.diagnosisHtn,
      diagDm: p.diagnosisDm,
      targetBp: p.bpTargetSbp === 130 ? '130/80' : '140/90',
    }));
    setMeds(p.medications.map((m) => ({ ...m })));
  }

  function updateMed(idx: number, key: keyof MedicationItem, val: string) {
    setMeds((prev) => prev.map((m, i) => (i === idx ? { ...m, [key]: val } : m)));
  }

  async function savePlan(e: React.FormEvent) {
    e.preventDefault();
    if (submittingRef.current) return;
    submittingRef.current = true;
    setErr('');
    setSaving(true);
    const [sbp, dbp] = form.targetBp === '130/80' ? [130, 80] : [140, 90];
    try {
      const res = await fetch('/api/treatment-plans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          patientId,
          referralId: referralId || null,
          diagnosisHtn: form.diagHtn,
          diagnosisDm: form.diagDm,
          bpTargetSbp: sbp,
          bpTargetDbp: dbp,
          medications: meds.filter((m) => m.drug.trim()),
          refillDays: form.refillDays,
          notes: form.notes.trim() || null,
        }),
      });
      const out = await res.json();
      if (!res.ok) {
        submittingRef.current = false;
        setSaving(false);
        setErr(out.error || 'Failed to save treatment plan');
        return;
      }
      router.replace(back.href);
    } catch {
      submittingRef.current = false;
      setSaving(false);
      setErr('Request failed');
    }
  }

  if (loadErr) {
    return (
      <>
        <Navbar />
        <main className="max-w-5xl mx-auto p-6 space-y-3">
          <div role="alert" className="p-3 bg-red-50 border border-red-300 text-red-700 text-sm rounded">{loadErr}</div>
          <Link href={back.href} className="text-sm underline text-blue-600">{back.label}</Link>
        </main>
      </>
    );
  }

  if (!data) {
    return (
      <>
        <Navbar />
        <main className="p-6 text-sm">Loading patient chart...</main>
      </>
    );
  }

  const pt = data.patient;

  return (
    <>
      <Navbar />
      <main className="max-w-5xl mx-auto p-6 space-y-5 text-sm">
        <div className="flex justify-between items-center">
          <div>
            <h1 className="text-xl font-bold">{pt.fullName} ({pt.age}y {pt.sex})</h1>
            <p className="text-slate-600">{pt.villageName} · {pt.phoneNo} · Status: {pt.careStatus}</p>
          </div>
          <Link href={back.href} className="underline text-blue-600">{back.label}</Link>
        </div>

        {err && <div role="alert" className="p-3 bg-red-50 border border-red-300 text-red-700 rounded">{err}</div>}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-white border p-4 rounded space-y-2">
            <h2 className="font-bold">Recent Screenings &amp; Labs</h2>
            {data.initialScreenings.slice(0, 3).map((s) => (
              <div key={s.id} className="text-xs border-b pb-1">
                Screening ({s.screenedAt.slice(0, 10)}): BP {s.finalSbp}/{s.finalDbp} · RBS {s.rbsMgDl}
              </div>
            ))}
            {data.labConfirmations.slice(0, 3).map((l) => (
              <div key={l.id} className="text-xs border-b pb-1">
                Lab ({l.testedAt.slice(0, 10)}): FBS {l.fbsMgDl ?? '-'} · PPBS {l.ppbsMgDl ?? '-'} · HbA1c {l.hba1cPct ?? '-'}
              </div>
            ))}
            {data.followupVisits.slice(0, 3).map((v) => (
              <div key={v.id} className="text-xs border-b pb-1">
                Followup ({v.visitedAt.slice(0, 10)}): BP {v.sbp}/{v.dbp} · {v.glucoseType ?? ''} {v.glucoseValueMgDl ?? ''} ({v.medicationAdherence})
              </div>
            ))}
          </div>

          <div className="bg-white border p-4 rounded space-y-2">
            <h2 className="font-bold">Current Active Card &amp; Annual Checks</h2>
            {data.activeTreatmentPlan ? (
              <div className="text-xs space-y-1">
                <div>Target BP: &lt;{data.activeTreatmentPlan.bpTargetSbp}/{data.activeTreatmentPlan.bpTargetDbp} · Next Due: {data.activeTreatmentPlan.nextFollowupDueDate}</div>
                <div>Meds: {data.activeTreatmentPlan.medications.map((m) => `${m.drug} ${m.dose} ${m.freq}`).join(', ')}</div>
              </div>
            ) : (
              <div className="text-xs text-slate-500">No active treatment plan yet</div>
            )}
            <div className="text-xs pt-2 border-t">
              Due: {[
                data.annualSurveillance.kidneyDue && 'Kidney',
                data.annualSurveillance.eyesDue && 'Eyes',
                data.annualSurveillance.heartDue && 'Heart',
                data.annualSurveillance.footDue && 'Foot',
              ].filter(Boolean).join(', ') || 'All up to date'}
            </div>
          </div>
        </div>

        <form onSubmit={savePlan} className="bg-white border p-5 rounded space-y-4">
          <div className="flex flex-wrap justify-between items-center gap-2">
            <h2 className="font-bold text-base">Prescribe / Update Digital Treatment Card</h2>
            <select aria-label="Load clinical protocol preset" onChange={(e) => applyPreset(e.target.value)} defaultValue="" className="border p-1.5 rounded text-xs">
              <option value="" disabled>Load IHCI / NP-NCD Protocol...</option>
              {IHCI_NPNCD_PROTOCOLS.map((p) => (
                <option key={p.id} value={p.id}>{p.title}</option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap gap-4">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={form.diagHtn} onChange={(e) => setForm((f) => ({ ...f, diagHtn: e.target.checked }))} />
              <span>Hypertension</span>
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={form.diagDm} onChange={(e) => setForm((f) => ({ ...f, diagDm: e.target.checked }))} />
              <span>Diabetes</span>
            </label>
            <select aria-label="Target blood pressure" value={form.targetBp} onChange={(e) => setForm((f) => ({ ...f, targetBp: e.target.value as '140/90' | '130/80' }))} className="border p-1.5 rounded">
              <option value="140/90">Target &lt; 140/90</option>
              <option value="130/80">Target &lt; 130/80</option>
            </select>
            <select aria-label="Refill duration" value={form.refillDays} onChange={(e) => setForm((f) => ({ ...f, refillDays: Number(e.target.value) as 15 | 30 | 60 | 90 }))} className="border p-1.5 rounded">
              <option value={15}>15 days refill</option>
              <option value={30}>30 days refill</option>
              <option value={60}>60 days refill</option>
              <option value={90}>90 days refill</option>
            </select>
          </div>

          <div className="space-y-2">
            <div className="font-medium">Medications</div>
            {meds.map((m, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <input aria-label={`Medication ${idx + 1} name`} value={m.drug} onChange={(e) => updateMed(idx, 'drug', e.target.value)} placeholder="Drug" className="border p-1.5 rounded" required />
                <input aria-label={`Medication ${idx + 1} dose`} value={m.dose} onChange={(e) => updateMed(idx, 'dose', e.target.value)} placeholder="Dose" className="border p-1.5 rounded" required />
                <input aria-label={`Medication ${idx + 1} frequency`} value={m.freq} onChange={(e) => updateMed(idx, 'freq', e.target.value)} placeholder="Freq" className="border p-1.5 rounded" required />
                <button
                  type="button"
                  onClick={() => setMeds((prev) => prev.filter((_, i) => i !== idx))}
                  disabled={meds.length <= 1}
                  className="border px-2 py-1 rounded text-xs disabled:opacity-40"
                >
                  Remove
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() => setMeds((prev) => [...prev, { drug: '', dose: '', freq: 'OD (Morning)' }])}
              className="border px-3 py-1 rounded text-xs"
            >
              + Add Medicine
            </button>
          </div>

          <textarea aria-label="Doctor notes" value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} rows={2} placeholder="Doctor notes (optional)" className="w-full border p-2 rounded" />

          <button type="submit" disabled={saving} className="bg-blue-600 text-white px-4 py-2 rounded disabled:opacity-50 disabled:cursor-not-allowed">
            {saving ? 'Saving...' : 'Save Treatment Card'}
          </button>
        </form>
      </main>
    </>
  );
}

export default function MoPatientPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm">Loading chart...</div>}>
      <MoPatientChart />
    </Suspense>
  );
}
