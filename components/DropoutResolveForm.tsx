'use client';

import { useId, useRef, useState } from 'react';
import { DROPOUT_REASONS } from '@/lib/clinical/rules';

interface DropoutResolveFormProps {
  taskId: string;
  allowClose?: boolean;
  multiline?: boolean;
  onSaved: () => void;
  onError: (msg: string) => void;
}

export function DropoutResolveForm({
  taskId,
  allowClose = true,
  multiline = false,
  onSaved,
  onError,
}: DropoutResolveFormProps) {
  const uid = useId();
  const [reasonCode, setReasonCode] = useState<string>(DROPOUT_REASONS[0].code);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  async function submitStatus(status: 'RE_ENGAGED' | 'CLOSED') {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      const res = await fetch(`/api/dropout-tasks/${taskId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reasonCode,
          outreachNotes: notes.trim() || null,
          status,
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        onError(d.error || 'Failed to update task');
        return;
      }
      setNotes('');
      onSaved();
    } catch {
      onError('Failed to update task');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <div className="border-t pt-2 space-y-2">
      <div>
        <label htmlFor={`${uid}-reason`} className="block text-xs font-medium mb-1">Reason</label>
        <select
          id={`${uid}-reason`}
          value={reasonCode}
          onChange={(e) => setReasonCode(e.target.value)}
          className="w-full border p-1.5 rounded"
        >
          {DROPOUT_REASONS.map((r) => (
            <option key={r.code} value={r.code}>{r.label}</option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor={`${uid}-notes`} className="block text-xs font-medium mb-1">Notes</label>
        {multiline ? (
          <textarea
            id={`${uid}-notes`}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            placeholder="What did you tell the patient / family?"
            className="w-full border p-2 rounded"
          />
        ) : (
          <input
            id={`${uid}-notes`}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Notes"
            className="w-full border p-1.5 rounded"
          />
        )}
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={saving}
          onClick={() => submitStatus('RE_ENGAGED')}
          className="bg-blue-600 text-white px-3 py-1 rounded text-xs disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {saving ? 'Saving...' : 'Mark Re-engaged'}
        </button>
        {allowClose && (
          <button
            type="button"
            disabled={saving}
            onClick={() => submitStatus('CLOSED')}
            className="border px-3 py-1 rounded text-xs disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {saving ? 'Saving...' : 'Close Task'}
          </button>
        )}
      </div>
    </div>
  );
}
