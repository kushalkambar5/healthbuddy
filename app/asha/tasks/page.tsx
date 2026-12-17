'use client';

import {useEffect,useState} from 'react';
import {Navbar} from '@/components/Navbar';
import {DROPOUT_REASONS} from '@/lib/clinical/rules';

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

export default function AshaTasksPage(){
  const [tasks,setTasks] = useState<TaskRow[]>([]);
  const [loading,setLoading] = useState(true);
  const [openId,setOpenId] = useState<string | null>(null);
  const [reasonCode,setReasonCode] = useState<string>(DROPOUT_REASONS[0].code);
  const [notes,setNotes] = useState('');
  const [msg,setMsg] = useState('');

  function loadTasks(){
    setLoading(true);
    fetch('/api/dropout-tasks?status=OPEN')
      .then((r) => r.json())
      .then((d) => setTasks(d.tasks ?? []))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    loadTasks();
  },[]);

  async function saveTask(id: string,status: 'RE_ENGAGED' | 'CLOSED'){
    setMsg('');
    const res = await fetch(`/api/dropout-tasks/${id}`,{
      method: 'PATCH',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        reasonCode,
        outreachNotes: notes.trim() || null,
        status,
      }),
    });
    if(res.ok){
      setOpenId(null);
      setNotes('');
      setMsg('Task updated');
      loadTasks();
    } else {
      const d = await res.json().catch(() => ({}));
      setMsg(d.error || 'Failed to update task');
    }
  }

  return (
    <div>
      <Navbar />
      <main className="max-w-5xl mx-auto p-6 space-y-4">
        <h1 className="text-xl font-bold">ASHA Outreach &amp; Dropout Tasks</h1>

        {msg && <div className="p-2 bg-blue-50 border border-blue-200 text-sm rounded">{msg}</div>}

        {loading && <div className="text-sm text-slate-500">Loading tasks...</div>}

        {!loading && tasks.length === 0 && (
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
                    onClick={() => {
                      setOpenId(openId === t.id ? null : t.id);
                      setNotes('');
                    }}
                    className="border px-3 py-1 rounded h-fit hover:bg-slate-50"
                  >
                    {openId === t.id ? 'Cancel' : 'Log Home Visit'}
                  </button>
                </div>
              </div>

              {openId === t.id && (
                <div className="border-t pt-3 space-y-2">
                  <div>
                    <label className="block text-xs font-medium mb-1">Reason</label>
                    <select
                      value={reasonCode}
                      onChange={(e) => setReasonCode(e.target.value)}
                      className="w-full border p-2 rounded"
                    >
                      {DROPOUT_REASONS.map((r) => (
                        <option key={r.code} value={r.code}>{r.label}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Visit Notes</label>
                    <textarea
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      rows={2}
                      className="w-full border p-2 rounded"
                      placeholder="What did you tell the patient / family?"
                    />
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => saveTask(t.id,'RE_ENGAGED')}
                      className="bg-blue-600 text-white px-3 py-1.5 rounded"
                    >
                      Mark Re-engaged
                    </button>
                    <button
                      type="button"
                      onClick={() => saveTask(t.id,'CLOSED')}
                      className="border px-3 py-1.5 rounded"
                    >
                      Close Task
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
