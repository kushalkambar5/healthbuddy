'use client';

import { useRef, useState } from 'react';

interface LabModalProps {
  patient: { id: string; fullName: string; age: number; sex: string };
  referralId?: string | null;
  mode: 'glucose' | 'organ';
  onClose: () => void;
  onSaved: (res: { glucoseClassification?: { label?: string }; routingOutcome?: { reason?: string } }) => void;
}

export function LabModal({ patient, referralId, mode, onClose, onSaved }: LabModalProps) {
  const [fbs, setFbs] = useState('');
  const [ppbs, setPpbs] = useState('');
  const [hba1c, setHba1c] = useState('');
  const [sbp, setSbp] = useState('');
  const [dbp, setDbp] = useState('');
  const [creatinine, setCreatinine] = useState('');
  const [egfr, setEgfr] = useState('');
  const [urineAlb, setUrineAlb] = useState<'none' | 'neg' | 'pos'>('none');
  const [lipidDone, setLipidDone] = useState(false);
  const [ecgDone, setEcgDone] = useState(false);
  const [eyeDone, setEyeDone] = useState(false);
  const [footDone, setFootDone] = useState(false);
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const submittingRef = useRef(false);

  async function saveLab(e: React.FormEvent) {
    e.preventDefault();
    if (submittingRef.current) return;
    submittingRef.current = true;
    setErr('');
    setSaving(true);
    try {
      const res = await fetch('/api/labs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          patientId: patient.id,
          referralId: referralId ?? null,
          fbsMgDl: fbs ? Number(fbs) : null,
          ppbsMgDl: ppbs ? Number(ppbs) : null,
          hba1cPct: hba1c ? Number(hba1c) : null,
          confirmSbp: sbp ? Number(sbp) : null,
          confirmDbp: dbp ? Number(dbp) : null,
          serumCreatinineMgDl: creatinine ? Number(creatinine) : null,
          egfr: egfr ? Number(egfr) : null,
          urineAlbuminPositive: urineAlb === 'none' ? null : urineAlb === 'pos',
          lipidProfileDone: lipidDone,
          ecgDone,
          eyeExamDone: eyeDone,
          footExamDone: footDone,
          notes: notes.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        submittingRef.current = false;
        setSaving(false);
        setErr(data.error || 'Could not save lab result');
        return;
      }
      onSaved(data);
    } catch {
      submittingRef.current = false;
      setSaving(false);
      setErr('Request failed');
    }
  }

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
      <div className="bg-white border rounded max-w-lg w-full p-5 max-h-[90vh] overflow-y-auto text-sm space-y-4">
        <div className="flex justify-between items-center border-b pb-2">
          <div>
            <div className="font-bold text-base">
              {mode === 'glucose' ? 'Stage-2 Glucose & BP Confirmation' : 'Annual Organ Surveillance'}
            </div>
            <div className="text-xs text-slate-600">
              {patient.fullName} ({patient.age}y {patient.sex})
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="border px-2 py-1 rounded text-xs disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Close
          </button>
        </div>

        {err && <div className="p-2 bg-red-50 border border-red-300 text-red-700 rounded">{err}</div>}

        <form onSubmit={saveLab} className="space-y-3">
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-xs mb-1">FBS (mg/dL)</label>
              <input type="number" value={fbs} onChange={(e) => setFbs(e.target.value)} className="w-full border p-1.5 rounded" />
            </div>
            <div>
              <label className="block text-xs mb-1">2hr PPBS</label>
              <input type="number" value={ppbs} onChange={(e) => setPpbs(e.target.value)} className="w-full border p-1.5 rounded" />
            </div>
            <div>
              <label className="block text-xs mb-1">HbA1c (%)</label>
              <input type="number" step="0.1" value={hba1c} onChange={(e) => setHba1c(e.target.value)} className="w-full border p-1.5 rounded" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs mb-1">Confirmatory SBP</label>
              <input type="number" value={sbp} onChange={(e) => setSbp(e.target.value)} className="w-full border p-1.5 rounded" />
            </div>
            <div>
              <label className="block text-xs mb-1">Confirmatory DBP</label>
              <input type="number" value={dbp} onChange={(e) => setDbp(e.target.value)} className="w-full border p-1.5 rounded" />
            </div>
          </div>

          <div className="border-t pt-3 grid grid-cols-3 gap-2">
            <div>
              <label className="block text-xs mb-1">Creatinine</label>
              <input type="number" step="0.01" value={creatinine} onChange={(e) => setCreatinine(e.target.value)} className="w-full border p-1.5 rounded" />
            </div>
            <div>
              <label className="block text-xs mb-1">eGFR</label>
              <input type="number" step="0.1" value={egfr} onChange={(e) => setEgfr(e.target.value)} className="w-full border p-1.5 rounded" />
            </div>
            <div>
              <label className="block text-xs mb-1">Urine Albumin</label>
              <select value={urineAlb} onChange={(e) => setUrineAlb(e.target.value as 'none' | 'neg' | 'pos')} className="w-full border p-1.5 rounded">
                <option value="none">Not done</option>
                <option value="neg">Negative</option>
                <option value="pos">Positive</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={lipidDone} onChange={(e) => setLipidDone(e.target.checked)} />
              <span>Lipid Profile Done</span>
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={ecgDone} onChange={(e) => setEcgDone(e.target.checked)} />
              <span>ECG Done</span>
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={eyeDone} onChange={(e) => setEyeDone(e.target.checked)} />
              <span>Eye / Fundus Exam</span>
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={footDone} onChange={(e) => setFootDone(e.target.checked)} />
              <span>Foot Exam Done</span>
            </label>
          </div>

          <div>
            <label className="block text-xs mb-1">Notes</label>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="w-full border p-1.5 rounded" />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="border px-3 py-1.5 rounded disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="bg-blue-600 text-white px-4 py-1.5 rounded disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {saving ? 'Saving...' : 'Save Lab'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
