'use client';

import { Suspense, useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Navbar } from '@/components/Navbar';

interface PatientInfo {
  id: string;
  fullName: string;
  age: number;
  sex: string;
  phoneNo: string;
  villageName: string;
  careStatus: string;
}

const INITIAL_VITALS = {
  sbp1: '',
  dbp1: '',
  sbp2: '',
  dbp2: '',
  pulseBpm: '',
  rbsMgDl: '',
  hasEmergency: false,
  notes: '',
};

function ScreeningForm() {
  const uid = useId();
  const params = useParams<{ patientId: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const patientId = params.patientId;
  const cbacId = searchParams.get('cbacId');

  const [pt, setPt] = useState<PatientInfo | null>(null);
  const [vitals, setVitals] = useState(INITIAL_VITALS);
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const submittingRef = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/patients/${patientId}`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setPt(d?.patient ?? null))
      .catch(() => {});
    return () => controller.abort();
  }, [patientId]);

  const needRepeat =
    (Number(vitals.sbp1) >= 140 || Number(vitals.dbp1) >= 90) &&
    vitals.sbp1 !== '' &&
    vitals.dbp1 !== '';

  async function saveScreening(e: React.FormEvent) {
    e.preventDefault();
    if (submittingRef.current) return;
    submittingRef.current = true;
    setErr('');
    setSaving(true);
    try {
      const res = await fetch('/api/screenings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          patientId,
          cbacAssessmentId: cbacId || null,
          sbp1: Number(vitals.sbp1),
          dbp1: Number(vitals.dbp1),
          sbp2: needRepeat && vitals.sbp2 ? Number(vitals.sbp2) : null,
          dbp2: needRepeat && vitals.dbp2 ? Number(vitals.dbp2) : null,
          pulseBpm: vitals.pulseBpm ? Number(vitals.pulseBpm) : null,
          rbsMgDl: Number(vitals.rbsMgDl),
          hasEmergencySymptoms: vitals.hasEmergency,
          notes: vitals.notes.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        submittingRef.current = false;
        setSaving(false);
        setErr(data.error || 'Failed to save screening');
        return;
      }
      router.replace('/aam/queue-1');
    } catch {
      submittingRef.current = false;
      setSaving(false);
      setErr('Request failed');
    }
  }

  return (
    <>
      <Navbar />
      <main className="max-w-3xl mx-auto p-6 space-y-5">
        <div className="flex items-center justify-between no-print">
          <h1 className="text-xl font-bold">Initial BP &amp; RBS Screening</h1>
          <Link href="/aam/queue-1" className="text-sm underline text-blue-600">Back to Queue 1</Link>
        </div>

        {pt && (
          <div className="bg-white border p-4 rounded text-sm">
            <span className="font-bold">{pt.fullName}</span> · {pt.age}y {pt.sex} · {pt.villageName} · {pt.phoneNo}
          </div>
        )}

        {err && <div role="alert" className="p-3 bg-red-50 border border-red-300 text-red-700 text-sm rounded">{err}</div>}

        <form onSubmit={saveScreening} className="bg-white border p-5 rounded space-y-4 text-sm">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor={`${uid}-sbp1`} className="block mb-1 font-medium">SBP 1 (mmHg) *</label>
              <input id={`${uid}-sbp1`} type="number" value={vitals.sbp1} onChange={(e) => setVitals((v) => ({ ...v, sbp1: e.target.value }))} className="w-full border p-2 rounded" required />
            </div>
            <div>
              <label htmlFor={`${uid}-dbp1`} className="block mb-1 font-medium">DBP 1 (mmHg) *</label>
              <input id={`${uid}-dbp1`} type="number" value={vitals.dbp1} onChange={(e) => setVitals((v) => ({ ...v, dbp1: e.target.value }))} className="w-full border p-2 rounded" required />
            </div>
          </div>

          {needRepeat && (
            <div className="p-3 bg-amber-50 border border-amber-300 rounded space-y-2">
              <div className="text-xs font-semibold text-amber-900">
                BP &gt;= 140/90: take repeat BP after 2-5 min rest
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor={`${uid}-sbp2`} className="block mb-1 font-medium">SBP 2 *</label>
                  <input id={`${uid}-sbp2`} type="number" value={vitals.sbp2} onChange={(e) => setVitals((v) => ({ ...v, sbp2: e.target.value }))} className="w-full border bg-white p-2 rounded" required />
                </div>
                <div>
                  <label htmlFor={`${uid}-dbp2`} className="block mb-1 font-medium">DBP 2 *</label>
                  <input id={`${uid}-dbp2`} type="number" value={vitals.dbp2} onChange={(e) => setVitals((v) => ({ ...v, dbp2: e.target.value }))} className="w-full border bg-white p-2 rounded" required />
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor={`${uid}-rbs`} className="block mb-1 font-medium">Day-1 RBS (mg/dL) *</label>
              <input id={`${uid}-rbs`} type="number" value={vitals.rbsMgDl} onChange={(e) => setVitals((v) => ({ ...v, rbsMgDl: e.target.value }))} className="w-full border p-2 rounded" required />
            </div>
            <div>
              <label htmlFor={`${uid}-pulse`} className="block mb-1 font-medium">Pulse (bpm)</label>
              <input id={`${uid}-pulse`} type="number" value={vitals.pulseBpm} onChange={(e) => setVitals((v) => ({ ...v, pulseBpm: e.target.value }))} className="w-full border p-2 rounded" />
            </div>
          </div>

          <label className="flex items-center gap-2">
            <input type="checkbox" checked={vitals.hasEmergency} onChange={(e) => setVitals((v) => ({ ...v, hasEmergency: e.target.checked }))} />
            <span>Emergency red-flag symptoms (chest pain, vision loss, neuro deficit)</span>
          </label>

          <div>
            <label htmlFor={`${uid}-notes`} className="block mb-1 font-medium">Notes</label>
            <textarea id={`${uid}-notes`} value={vitals.notes} onChange={(e) => setVitals((v) => ({ ...v, notes: e.target.value }))} rows={2} className="w-full border p-2 rounded" />
          </div>

          <button type="submit" disabled={saving} className="bg-blue-600 text-white px-4 py-2 rounded disabled:opacity-50 disabled:cursor-not-allowed">
            {saving ? 'Saving...' : 'Save Screening'}
          </button>
        </form>
      </main>
    </>
  );
}

export default function ScreenPatientPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm">Loading screening form...</div>}>
      <ScreeningForm />
    </Suspense>
  );
}
