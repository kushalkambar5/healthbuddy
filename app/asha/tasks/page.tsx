'use client';

import { useEffect, useState } from 'react';
import { DropoutResolveForm } from '@/components/DropoutResolveForm';
import { Navbar } from '@/components/Navbar';

interface TaskRow {
  id: string;
  fullName: string;
  age: number;
  phoneNo: string;
  villageName: string;
  taskType: string;
  daysOverdue: number;
  referralCode: string | null;
  referralReason: string | null;
  nextFollowupDueDate: string | null;
}

export default function AshaTasksPage() {
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [msg, setMsg] = useState('');

  function loadTasks() {
    setLoading(true);
    setError('');
    fetch('/api/dropout-tasks?status=OPEN')
      .then((r) => {
        if (!r.ok) throw new Error('Failed to load tasks');
        return r.json();
      })
      .then((d) => setTasks(d.tasks ?? []))
      .catch(() => setError('Could not load outreach tasks'))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/dropout-tasks?status=OPEN', { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw new Error('Failed to load tasks');
        return r.json();
      })
      .then((d) => setTasks(d.tasks ?? []))
      .catch((err) => {
        if (err?.name !== 'AbortError') setError('Could not load outreach tasks');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  return (
    <>
      <Navbar />
      <main className="max-w-5xl mx-auto p-6 space-y-4">
        <h1 className="text-xl font-bold">ASHA Outreach &amp; Dropout Tasks</h1>

        {error && <div role="alert" className="p-3 bg-red-50 border border-red-300 text-red-700 text-sm rounded">{error}</div>}
        {msg && <div className="p-2 bg-blue-50 border border-blue-200 text-sm rounded">{msg}</div>}

        {loading && <div className="text-sm text-slate-500">Loading tasks...</div>}

        {!loading && !error && tasks.length === 0 && (
          <div className="bg-white border p-4 rounded text-sm text-slate-600">
            No open outreach tasks right now.
          </div>
        )}

        <div className="space-y-3">
          {tasks.map((t) => (
            <div key={t.id} className="bg-white border p-4 rounded text-sm space-y-2">
              <div className="flex flex-wrap justify-between gap-2">
                <div>
                  <span className="font-bold">{t.fullName}</span> ({t.age}y) · {t.villageName} · {t.phoneNo}
                  <div className="text-xs text-slate-600 mt-0.5">
                    {t.taskType} · {t.daysOverdue} days overdue
                    {t.referralCode ? ` · Ref ${t.referralCode}` : ''}
                    {t.nextFollowupDueDate ? ` · Due ${t.nextFollowupDueDate}` : ''}
                  </div>
                  {t.referralReason && <div className="text-xs text-slate-500 mt-0.5">{t.referralReason}</div>}
                </div>
                <div className="flex gap-2 h-fit">
                  <a href={`tel:${t.phoneNo}`} className="border border-green-600 text-green-700 px-3 py-1 rounded">
                    Call
                  </a>
                  <button
                    type="button"
                    onClick={() => setOpenId(openId === t.id ? null : t.id)}
                    className="border px-3 py-1 rounded h-fit hover:bg-slate-50"
                  >
                    {openId === t.id ? 'Cancel' : 'Log Home Visit'}
                  </button>
                </div>
              </div>

              {openId === t.id && (
                <DropoutResolveForm
                  taskId={t.id}
                  multiline
                  onSaved={() => {
                    setOpenId(null);
                    setMsg('Task updated');
                    loadTasks();
                  }}
                  onError={setMsg}
                />
              )}
            </div>
          ))}
        </div>
      </main>
    </>
  );
}
