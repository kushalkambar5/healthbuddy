'use client';

import { useRef, useState } from 'react';
import { DROPOUT_REASONS } from '@/lib/clinical/rules';

interface DropoutResolveFormProps {
  taskId: string;
  showLabels?: boolean;
  multilineNotes?: boolean;
  notesPlaceholder?: string;
  reengagedLabel?: string;
  closeLabel?: string;
  allowClose?: boolean;
  successMessage: string;
  errorMessage?: string;
  onResolved: (message: string) => void;
  onError: (message: string) => void;
}

export function DropoutResolveForm({
  taskId,
  showLabels = false,
  multilineNotes = false,
  notesPlaceholder = 'Notes',
  reengagedLabel = 'Re-engaged',
  closeLabel = 'Close',
  allowClose = true,
  successMessage,
  errorMessage = 'Failed to update task',
  onResolved,
  onError,
}: DropoutResolveFormProps) {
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
        onError(d.error || errorMessage);
        return;
      }
      setNotes('');
      onResolved(successMessage);
    } catch {
      onError(errorMessage);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <div className="border-t pt-2 space-y-2">
      <div>
        {showLabels && <label className="block text-xs font-medium mb-1">Reason</label>}
        <select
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
        {showLabels && <label className="block text-xs font-medium mb-1">Visit Notes</label>}
        {multilineNotes ? (
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            placeholder={notesPlaceholder}
            className="w-full border p-2 rounded"
          />
        ) : (
          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={notesPlaceholder}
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
          {saving ? 'Saving...' : reengagedLabel}
        </button>
        {allowClose && (
          <button
            type="button"
            disabled={saving}
            onClick={() => submitStatus('CLOSED')}
            className="border px-3 py-1 rounded text-xs disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {saving ? 'Saving...' : closeLabel}
          </button>
        )}
      </div>
    </div>
  );
}
