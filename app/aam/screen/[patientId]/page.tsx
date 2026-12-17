'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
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

function ScreeningForm() {
  const params = useParams<{ patientId: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const patientId = params.patientId;
  const cbacId = searchParams.get('cbacId');

  const [pt, setPt] = useState<PatientInfo | null>(null);
  const [sbp1, setSbp1] = useState('');
  const [dbp1, setDbp1] = useState('');
  const [sbp2, setSbp2] = useState('');
  const [dbp2, setDbp2] = useState('');
  const [pulseBpm, setPulseBpm] = useState('');
  const [rbsMgDl, setRbsMgDl] = useState('');
  const [hasEmergency, setHasEmergency] = useState(false);
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const submittingRef = useRef(false);

  useEffect(() => {
    fetch(`/api/patients/${patientId}`)
      .then((r) => r.json())
      .then((d) => setPt(d.patient ?? null))
      .catch(() => {});
  }, [patientId]);

  const needRepeat = (Number(sbp1) >= 140 || Number(dbp1) >= 90) && sbp1 !== '' && dbp1 !== '';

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
          sbp1: Number(sbp1),
          dbp1: Number(dbp1),
          sbp2: needRepeat && sbp2 ? Number(sbp2) : null,
          dbp2: needRepeat && dbp2 ? Number(dbp2) : null,
          pulseBpm: pulseBpm ? Number(pulseBpm) : null,
          rbsMgDl: Number(rbsMgDl),
          hasEmergencySymptoms: hasEmergency,
          notes: notes.trim() || null,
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
    <div>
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

        {err && <div className="p-3 bg-red-50 border border-red-300 text-red-700 text-sm rounded">{err}</div>}

        <form onSubmit={saveScreening} className="bg-white border p-5 rounded space-y-4 text-sm">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block mb-1 font-medium">SBP 1 (mmHg) *</label>
              <input type="number" value={sbp1} onChange={(e) => setSbp1(e.target.value)} className="w-full border p-2 rounded" required />
            </div>
            <div>
              <label className="block mb-1 font-medium">DBP 1 (mmHg) *</label>
              <input type="number" value={dbp1} onChange={(e) => setDbp1(e.target.value)} className="w-full border p-2 rounded" required />
            </div>
          </div>

          {needRepeat && (
            <div className="p-3 bg-amber-50 border border-amber-300 rounded space-y-2">
              <div className="text-xs font-semibold text-amber-900">
                BP &gt;= 140/90: take repeat BP after 2-5 min rest
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block mb-1 font-medium">SBP 2 *</label>
                  <input type="number" value={sbp2} onChange={(e) => setSbp2(e.target.value)} className="w-full border bg-white p-2 rounded" required />
                </div>
                <div>
                  <label className="block mb-1 font-medium">DBP 2 *</label>
                  <input type="number" value={dbp2} onChange={(e) => setDbp2(e.target.value)} className="w-full border bg-white p-2 rounded" required />
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block mb-1 font-medium">Day-1 RBS (mg/dL) *</label>
              <input type="number" value={rbsMgDl} onChange={(e) => setRbsMgDl(e.target.value)} className="w-full border p-2 rounded" required />
            </div>
            <div>
              <label className="block mb-1 font-medium">Pulse (bpm)</label>
              <input type="number" value={pulseBpm} onChange={(e) => setPulseBpm(e.target.value)} className="w-full border p-2 rounded" />
            </div>
          </div>

          <label className="flex items-center gap-2">
            <input type="checkbox" checked={hasEmergency} onChange={(e) => setHasEmergency(e.target.checked)} />
            <span>Emergency red-flag symptoms (chest pain, vision loss, neuro deficit)</span>
          </label>

          <div>
            <label className="block mb-1 font-medium">Notes</label>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="w-full border p-2 rounded" />
          </div>

          <button type="submit" disabled={saving} className="bg-blue-600 text-white px-4 py-2 rounded disabled:opacity-50 disabled:cursor-not-allowed">
            {saving ? 'Saving...' : 'Save Screening'}
          </button>
        </form>
      </main>
    </div>
  );
}

export default function ScreenPatientPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm">Loading screening form...</div>}>
      <ScreeningForm />
    </Suspense>
  );
}
