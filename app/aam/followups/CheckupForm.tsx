'use client';

import { useRef, useState } from 'react';

interface CheckupFormProps {
  patientId: string;
  onSaved: (message: string) => void;
  onError: (message: string) => void;
}

const INITIAL_FORM = {
  sbp: '',
  dbp: '',
  gType: '' as '' | 'FBS' | 'PPBS' | 'RBS',
  gVal: '',
  adherence: 'REGULAR' as 'REGULAR' | 'IRREGULAR' | 'STOPPED',
  sideEffects: false,
  redFlag: false,
  refillDays: '30',
  notes: '',
};

export function CheckupForm({ patientId, onSaved, onError }: CheckupFormProps) {
  const [form, setForm] = useState(INITIAL_FORM);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  async function submitCheckup(e: React.FormEvent) {
    e.preventDefault();
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      const res = await fetch('/api/followups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          patientId,
          sbp: Number(form.sbp),
          dbp: Number(form.dbp),
          glucoseType: form.gType || null,
          glucoseValueMgDl: form.gType && form.gVal ? Number(form.gVal) : null,
          medicationAdherence: form.adherence,
          sideEffectsReported: form.sideEffects,
          hasRedFlagSymptoms: form.redFlag,
          medicineRefillIssuedDays: Number(form.refillDays),
          additionalDetails: form.notes.trim() || null,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        onError(d.error || 'Error saving followup');
        return;
      }
      setForm(INITIAL_FORM);
      onSaved(
        d.evaluation?.escalatedToMo
          ? `Visit saved & escalated to MO (${(d.evaluation.escalationReasons ?? []).join(', ')})`
          : `Visit saved. Next due: ${d.nextFollowupDueDate}`,
      );
    } catch {
      onError('Error saving followup');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submitCheckup} className="border-t pt-3 grid grid-cols-2 sm:grid-cols-4 gap-2">
      <input
        aria-label="Systolic BP"
        type="number"
        placeholder="SBP *"
        value={form.sbp}
        onChange={(e) => setForm((f) => ({ ...f, sbp: e.target.value }))}
        className="border p-1.5 rounded"
        required
      />
      <input
        aria-label="Diastolic BP"
        type="number"
        placeholder="DBP *"
        value={form.dbp}
        onChange={(e) => setForm((f) => ({ ...f, dbp: e.target.value }))}
        className="border p-1.5 rounded"
        required
      />
      <select
        aria-label="Glucose test type"
        value={form.gType}
        onChange={(e) => setForm((f) => ({ ...f, gType: e.target.value as '' | 'FBS' | 'PPBS' | 'RBS' }))}
        className="border p-1.5 rounded"
      >
        <option value="">No Glucose</option>
        <option value="FBS">FBS</option>
        <option value="PPBS">PPBS</option>
        <option value="RBS">RBS</option>
      </select>
      <input
        aria-label="Glucose reading in mg/dL"
        type="number"
        placeholder="Glucose mg/dL"
        value={form.gVal}
        onChange={(e) => setForm((f) => ({ ...f, gVal: e.target.value }))}
        className="border p-1.5 rounded"
      />

      <select
        aria-label="Medication adherence"
        value={form.adherence}
        onChange={(e) => setForm((f) => ({ ...f, adherence: e.target.value as 'REGULAR' | 'IRREGULAR' | 'STOPPED' }))}
        className="border p-1.5 rounded"
      >
        <option value="REGULAR">Regular</option>
        <option value="IRREGULAR">Irregular</option>
        <option value="STOPPED">Stopped</option>
      </select>
      <select
        aria-label="Refill days issued"
        value={form.refillDays}
        onChange={(e) => setForm((f) => ({ ...f, refillDays: e.target.value }))}
        className="border p-1.5 rounded"
      >
        <option value="0">0 days</option>
        <option value="15">15 days</option>
        <option value="30">30 days</option>
        <option value="60">60 days</option>
        <option value="90">90 days</option>
      </select>
      <label className="flex items-center gap-1 text-xs">
        <input type="checkbox" checked={form.sideEffects} onChange={(e) => setForm((f) => ({ ...f, sideEffects: e.target.checked }))} />
        Side effects
      </label>
      <label className="flex items-center gap-1 text-xs">
        <input type="checkbox" checked={form.redFlag} onChange={(e) => setForm((f) => ({ ...f, redFlag: e.target.checked }))} />
        Red flags
      </label>

      <input
        aria-label="Visit notes"
        placeholder="Notes (optional)"
        value={form.notes}
        onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
        className="border p-1.5 rounded col-span-2 sm:col-span-3"
      />
      <button type="submit" disabled={saving} className="bg-green-700 text-white px-3 py-1.5 rounded disabled:opacity-50 disabled:cursor-not-allowed">
        {saving ? 'Saving...' : 'Save Visit'}
      </button>
    </form>
  );
}
