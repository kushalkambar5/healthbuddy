'use client';

import { useEffect, useId, useRef, useState } from 'react';

interface LabModalProps {
  patient: { id: string; fullName: string; age: number; sex: string };
  referralId?: string | null;
  mode: 'glucose' | 'organ';
  onClose: () => void;
  onSaved: (res: { glucoseClassification?: { label?: string }; routingOutcome?: { reason?: string } }) => void;
}

const INITIAL_FORM = {
  fbs: '',
  ppbs: '',
  hba1c: '',
  sbp: '',
  dbp: '',
  creatinine: '',
  egfr: '',
  urineAlb: 'none' as 'none' | 'neg' | 'pos',
  lipidDone: false,
  ecgDone: false,
  eyeDone: false,
  footDone: false,
  notes: '',
};

export function LabModal({ patient, referralId, mode, onClose, onSaved }: LabModalProps) {
  const uid = useId();
  const titleId = `${uid}-title`;
  const [form, setForm] = useState(INITIAL_FORM);
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const submittingRef = useRef(false);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !submittingRef.current) {
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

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
          fbsMgDl: form.fbs ? Number(form.fbs) : null,
          ppbsMgDl: form.ppbs ? Number(form.ppbs) : null,
          hba1cPct: form.hba1c ? Number(form.hba1c) : null,
          confirmSbp: form.sbp ? Number(form.sbp) : null,
          confirmDbp: form.dbp ? Number(form.dbp) : null,
          serumCreatinineMgDl: form.creatinine ? Number(form.creatinine) : null,
          egfr: form.egfr ? Number(form.egfr) : null,
          urineAlbuminPositive: form.urineAlb === 'none' ? null : form.urineAlb === 'pos',
          lipidProfileDone: form.lipidDone,
          ecgDone: form.ecgDone,
          eyeExamDone: form.eyeDone,
          footExamDone: form.footDone,
          notes: form.notes.trim() || null,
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
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="bg-white border rounded max-w-lg w-full p-5 max-h-[90vh] overflow-y-auto text-sm space-y-4"
      >
        <div className="flex justify-between items-center border-b pb-2">
          <div>
            <h2 id={titleId} className="font-bold text-base">
              {mode === 'glucose' ? 'Stage-2 Glucose & BP Confirmation' : 'Annual Organ Surveillance'}
            </h2>
            <p className="text-xs text-slate-600">
              {patient.fullName} ({patient.age}y {patient.sex})
            </p>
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

        {err && <div role="alert" className="p-2 bg-red-50 border border-red-300 text-red-700 rounded">{err}</div>}

        <form onSubmit={saveLab} className="space-y-3">
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label htmlFor={`${uid}-fbs`} className="block text-xs mb-1">FBS (mg/dL)</label>
              <input id={`${uid}-fbs`} type="number" value={form.fbs} onChange={(e) => setForm((f) => ({ ...f, fbs: e.target.value }))} className="w-full border p-1.5 rounded" />
            </div>
            <div>
              <label htmlFor={`${uid}-ppbs`} className="block text-xs mb-1">2hr PPBS</label>
              <input id={`${uid}-ppbs`} type="number" value={form.ppbs} onChange={(e) => setForm((f) => ({ ...f, ppbs: e.target.value }))} className="w-full border p-1.5 rounded" />
            </div>
            <div>
              <label htmlFor={`${uid}-hba1c`} className="block text-xs mb-1">HbA1c (%)</label>
              <input id={`${uid}-hba1c`} type="number" step="0.1" value={form.hba1c} onChange={(e) => setForm((f) => ({ ...f, hba1c: e.target.value }))} className="w-full border p-1.5 rounded" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor={`${uid}-sbp`} className="block text-xs mb-1">Confirmatory SBP</label>
              <input id={`${uid}-sbp`} type="number" value={form.sbp} onChange={(e) => setForm((f) => ({ ...f, sbp: e.target.value }))} className="w-full border p-1.5 rounded" />
            </div>
            <div>
              <label htmlFor={`${uid}-dbp`} className="block text-xs mb-1">Confirmatory DBP</label>
              <input id={`${uid}-dbp`} type="number" value={form.dbp} onChange={(e) => setForm((f) => ({ ...f, dbp: e.target.value }))} className="w-full border p-1.5 rounded" />
            </div>
          </div>

          <div className="border-t pt-3 grid grid-cols-3 gap-2">
            <div>
              <label htmlFor={`${uid}-creat`} className="block text-xs mb-1">Creatinine</label>
              <input id={`${uid}-creat`} type="number" step="0.01" value={form.creatinine} onChange={(e) => setForm((f) => ({ ...f, creatinine: e.target.value }))} className="w-full border p-1.5 rounded" />
            </div>
            <div>
              <label htmlFor={`${uid}-egfr`} className="block text-xs mb-1">eGFR</label>
              <input id={`${uid}-egfr`} type="number" step="0.1" value={form.egfr} onChange={(e) => setForm((f) => ({ ...f, egfr: e.target.value }))} className="w-full border p-1.5 rounded" />
            </div>
            <div>
              <label htmlFor={`${uid}-alb`} className="block text-xs mb-1">Urine Albumin</label>
              <select id={`${uid}-alb`} value={form.urineAlb} onChange={(e) => setForm((f) => ({ ...f, urineAlb: e.target.value as 'none' | 'neg' | 'pos' }))} className="w-full border p-1.5 rounded">
                <option value="none">Not done</option>
                <option value="neg">Negative</option>
                <option value="pos">Positive</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={form.lipidDone} onChange={(e) => setForm((f) => ({ ...f, lipidDone: e.target.checked }))} />
              <span>Lipid Profile Done</span>
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={form.ecgDone} onChange={(e) => setForm((f) => ({ ...f, ecgDone: e.target.checked }))} />
              <span>ECG Done</span>
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={form.eyeDone} onChange={(e) => setForm((f) => ({ ...f, eyeDone: e.target.checked }))} />
              <span>Eye / Fundus Exam</span>
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={form.footDone} onChange={(e) => setForm((f) => ({ ...f, footDone: e.target.checked }))} />
              <span>Foot Exam Done</span>
            </label>
          </div>

          <div>
            <label htmlFor={`${uid}-notes`} className="block text-xs mb-1">Notes</label>
            <textarea id={`${uid}-notes`} value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} rows={2} className="w-full border p-1.5 rounded" />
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
