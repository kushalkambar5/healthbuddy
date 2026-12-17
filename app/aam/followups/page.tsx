'use client';

import {useEffect,useState} from 'react';
import {Navbar} from '@/components/Navbar';
import {DROPOUT_REASONS} from '@/lib/clinical/rules';

interface ActiveFollowupItem {
  patientId: string;
  fullName: string;
  age: number;
  villageName: string;
  phoneNo: string;
  bpTargetSbp: number;
  bpTargetDbp: number;
  nextFollowupDueDate: string;
  medications: {drug: string; dose: string; freq: string}[];
  localizedReminder: string;
}

interface OverdueTaskItem {
  taskId: string;
  patientId: string;
  fullName: string;
  age: number;
  villageName: string;
  phoneNo: string;
  daysOverdue: number;
}

interface AnnualDueItem {
  patientId: string;
  fullName: string;
  age: number;
  phoneNo: string;
  villageName: string;
  kidneyDue: boolean;
  eyesDue: boolean;
  heartDue: boolean;
  footDue: boolean;
}

export default function AamFollowupsPage(){
  const [tab,setTab] = useState<'due' | 'track' | 'day61' | 'annual'>('due');
  const [upcomingDue,setUpcomingDue] = useState<ActiveFollowupItem[]>([]);
  const [onTrack,setOnTrack] = useState<ActiveFollowupItem[]>([]);
  const [day61,setDay61] = useState<OverdueTaskItem[]>([]);
  const [annualDue,setAnnualDue] = useState<AnnualDueItem[]>([]);
  const [loading,setLoading] = useState(true);
  const [msg,setMsg] = useState('');

  // inline checkup form state
  const [visitPtId,setVisitPtId] = useState<string | null>(null);
  const [sbp,setSbp] = useState('');
  const [dbp,setDbp] = useState('');
  const [gType,setGType] = useState<'' | 'FBS' | 'PPBS' | 'RBS'>('');
  const [gVal,setGVal] = useState('');
  const [adherence,setAdherence] = useState<'REGULAR' | 'IRREGULAR' | 'STOPPED'>('REGULAR');
  const [sideEffects,setSideEffects] = useState(false);
  const [redFlag,setRedFlag] = useState(false);
  const [refillDays,setRefillDays] = useState('30');
  const [visitNotes,setVisitNotes] = useState('');

  // inline day61 outreach state
  const [taskOpenId,setTaskOpenId] = useState<string | null>(null);
  const [reasonCode,setReasonCode] = useState<string>(DROPOUT_REASONS[0].code);
  const [taskNotes,setTaskNotes] = useState('');

  function loadQueue(){
    setLoading(true);
    fetch('/api/queues/followup')
      .then((r) => r.json())
      .then((d) => {
        setUpcomingDue(d.upcoming_due ?? []);
        setOnTrack(d.on_track ?? []);
        setDay61(d.overdue_61_90 ?? []);
        setAnnualDue(d.annual_surveillance_due ?? []);
      })
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    loadQueue();
  },[]);

  async function submitCheckup(e: React.FormEvent,patientId: string){
    e.preventDefault();
    setMsg('');
    const res = await fetch('/api/followups',{
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        patientId,
        sbp: Number(sbp),
        dbp: Number(dbp),
        glucoseType: gType || null,
        glucoseValueMgDl: gType && gVal ? Number(gVal) : null,
        medicationAdherence: adherence,
        sideEffectsReported: sideEffects,
        hasRedFlagSymptoms: redFlag,
        medicineRefillIssuedDays: Number(refillDays),
        additionalDetails: visitNotes.trim() || null,
      }),
    });
    const d = await res.json();
    if(!res.ok){
      setMsg(d.error || 'Error saving followup');
      return;
    }
    setVisitPtId(null);
    setSbp('');
    setDbp('');
    setGType('');
    setGVal('');
    setVisitNotes('');
    setMsg(
      d.evaluation?.escalatedToMo
        ? `Visit saved & escalated to MO (${(d.evaluation.escalationReasons ?? []).join(', ')})`
        : `Visit saved. Next due: ${d.nextFollowupDueDate}`,
    );
    loadQueue();
  }

  async function resolveDay61(taskId: string){
    const res = await fetch(`/api/dropout-tasks/${taskId}`,{
      method: 'PATCH',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        reasonCode,
        outreachNotes: taskNotes.trim() || null,
        status: 'RE_ENGAGED',
      }),
    });
    if(res.ok){
      setTaskOpenId(null);
      setTaskNotes('');
      setMsg('Outreach task updated');
      loadQueue();
    }
  }

  const activeList = tab === 'due' ? upcomingDue : onTrack;

  return (
    <div>
      <Navbar />
      <main className="max-w-6xl mx-auto p-6 space-y-5">
        <h1 className="text-xl font-bold">Queue 3: 30-Day Followups &amp; Refills</h1>

        {msg && <div className="p-3 bg-blue-50 border border-blue-300 text-sm rounded">{msg}</div>}

        <div className="flex flex-wrap gap-2 text-sm">
          <button type="button" onClick={() => setTab('due')} className={`px-3 py-1.5 rounded border ${tab === 'due' ? 'bg-blue-600 text-white border-blue-600' : 'bg-white'}`}>
            Upcoming Due ({upcomingDue.length})
          </button>
          <button type="button" onClick={() => setTab('track')} className={`px-3 py-1.5 rounded border ${tab === 'track' ? 'bg-blue-600 text-white border-blue-600' : 'bg-white'}`}>
            On Track ({onTrack.length})
          </button>
          <button type="button" onClick={() => setTab('day61')} className={`px-3 py-1.5 rounded border ${tab === 'day61' ? 'bg-blue-600 text-white border-blue-600' : 'bg-white'}`}>
            Day 61-90 Outreach ({day61.length})
          </button>
          <button type="button" onClick={() => setTab('annual')} className={`px-3 py-1.5 rounded border ${tab === 'annual' ? 'bg-blue-600 text-white border-blue-600' : 'bg-white'}`}>
            Annual Checks Due ({annualDue.length})
          </button>
        </div>

        {(tab === 'due' || tab === 'track') && (
          <div className="space-y-3">
            {activeList.map((p) => (
              <div key={p.patientId} className="bg-white border p-4 rounded text-sm space-y-2">
                <div className="flex flex-wrap justify-between gap-2">
                  <div>
                    <div className="font-bold">
                      {p.fullName} ({p.age}y) · {p.villageName} · {p.phoneNo}
                    </div>
                    <div className="text-xs text-slate-600">
                      Due: {p.nextFollowupDueDate} · Target &lt;{p.bpTargetSbp}/{p.bpTargetDbp} · Meds: {p.medications.map((m) => `${m.drug} ${m.dose}`).join(', ')}
                    </div>
                    <div className="text-xs text-slate-500 mt-1">Reminder: {p.localizedReminder}</div>
                  </div>
                  <div className="flex gap-1.5 h-fit">
                    <a href={`tel:${p.phoneNo}`} className="border border-green-600 text-green-700 px-2.5 py-1 rounded text-xs">
                      Call
                    </a>
                    <button
                      type="button"
                      onClick={() => setVisitPtId(visitPtId === p.patientId ? null : p.patientId)}
                      className="bg-blue-600 text-white px-3 py-1 rounded h-fit text-xs"
                    >
                      {visitPtId === p.patientId ? 'Close' : 'Record Checkup'}
                    </button>
                  </div>
                </div>

                {visitPtId === p.patientId && (
                  <form onSubmit={(e) => submitCheckup(e,p.patientId)} className="border-t pt-3 grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <input type="number" placeholder="SBP *" value={sbp} onChange={(e) => setSbp(e.target.value)} className="border p-1.5 rounded" required />
                    <input type="number" placeholder="DBP *" value={dbp} onChange={(e) => setDbp(e.target.value)} className="border p-1.5 rounded" required />
                    <select value={gType} onChange={(e) => setGType(e.target.value as '' | 'FBS' | 'PPBS' | 'RBS')} className="border p-1.5 rounded">
                      <option value="">No Glucose</option>
                      <option value="FBS">FBS</option>
                      <option value="PPBS">PPBS</option>
                      <option value="RBS">RBS</option>
                    </select>
                    <input type="number" placeholder="Glucose mg/dL" value={gVal} onChange={(e) => setGVal(e.target.value)} className="border p-1.5 rounded" />

                    <select value={adherence} onChange={(e) => setAdherence(e.target.value as 'REGULAR' | 'IRREGULAR' | 'STOPPED')} className="border p-1.5 rounded">
                      <option value="REGULAR">Regular</option>
                      <option value="IRREGULAR">Irregular</option>
                      <option value="STOPPED">Stopped</option>
                    </select>
                    <select value={refillDays} onChange={(e) => setRefillDays(e.target.value)} className="border p-1.5 rounded">
                      <option value="0">0 days</option>
                      <option value="15">15 days</option>
                      <option value="30">30 days</option>
                      <option value="60">60 days</option>
                      <option value="90">90 days</option>
                    </select>
                    <label className="flex items-center gap-1 text-xs">
                      <input type="checkbox" checked={sideEffects} onChange={(e) => setSideEffects(e.target.checked)} />
                      Side effects
                    </label>
                    <label className="flex items-center gap-1 text-xs">
                      <input type="checkbox" checked={redFlag} onChange={(e) => setRedFlag(e.target.checked)} />
                      Red flags
                    </label>

                    <input
                      placeholder="Notes (optional)"
                      value={visitNotes}
                      onChange={(e) => setVisitNotes(e.target.value)}
                      className="border p-1.5 rounded col-span-2 sm:col-span-3"
                    />
                    <button type="submit" className="bg-green-700 text-white px-3 py-1.5 rounded">
                      Save Visit
                    </button>
                  </form>
                )}
              </div>
            ))}
            {activeList.length === 0 && (
              <div className="bg-white border p-4 rounded text-sm text-slate-500">
                {loading ? 'Loading...' : 'No patients in this tab'}
              </div>
            )}
          </div>
        )}

        {tab === 'day61' && (
          <div className="space-y-3">
            {day61.map((t) => (
              <div key={t.taskId} className="bg-white border p-4 rounded text-sm space-y-2">
                <div className="flex justify-between">
                  <div>
                    <span className="font-bold">{t.fullName}</span> ({t.age}y) · {t.villageName} · {t.phoneNo} · {t.daysOverdue} days overdue
                  </div>
                  <div className="flex gap-1.5">
                    <a href={`tel:${t.phoneNo}`} className="border border-green-600 text-green-700 px-2.5 py-1 rounded text-xs">
                      Call
                    </a>
                    <button type="button" onClick={() => setTaskOpenId(taskOpenId === t.taskId ? null : t.taskId)} className="border px-2.5 py-1 rounded text-xs">
                      Resolve
                    </button>
                  </div>
                </div>
                {taskOpenId === t.taskId && (
                  <div className="border-t pt-2 space-y-2">
                    <select value={reasonCode} onChange={(e) => setReasonCode(e.target.value)} className="w-full border p-1.5 rounded">
                      {DROPOUT_REASONS.map((r) => (
                        <option key={r.code} value={r.code}>{r.label}</option>
                      ))}
                    </select>
                    <input value={taskNotes} onChange={(e) => setTaskNotes(e.target.value)} placeholder="Notes" className="w-full border p-1.5 rounded" />
                    <button type="button" onClick={() => resolveDay61(t.taskId)} className="bg-blue-600 text-white px-3 py-1 rounded">
                      Mark Re-engaged
                    </button>
                  </div>
                )}
              </div>
            ))}
            {day61.length === 0 && <div className="bg-white border p-4 rounded text-sm text-slate-500">None</div>}
          </div>
        )}

        {tab === 'annual' && (
          <div className="bg-white border rounded overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b">
                <tr>
                  <th className="p-3">Patient</th>
                  <th className="p-3">Village</th>
                  <th className="p-3">Kidney</th>
                  <th className="p-3">Eyes</th>
                  <th className="p-3">Heart</th>
                  <th className="p-3">Foot</th>
                  <th className="p-3">Call</th>
                </tr>
              </thead>
              <tbody>
                {annualDue.map((a) => (
                  <tr key={a.patientId} className="border-b last:border-0">
                    <td className="p-3 font-medium">
                      {a.fullName} ({a.age}y)
                      <div className="text-xs text-slate-500">{a.phoneNo}</div>
                    </td>
                    <td className="p-3">{a.villageName}</td>
                    <td className="p-3">{a.kidneyDue ? 'Due' : 'OK'}</td>
                    <td className="p-3">{a.eyesDue ? 'Due' : 'OK'}</td>
                    <td className="p-3">{a.heartDue ? 'Due' : 'OK'}</td>
                    <td className="p-3">{a.footDue ? 'Due' : 'OK'}</td>
                    <td className="p-3">
                      <a href={`tel:${a.phoneNo}`} className="border border-green-600 text-green-700 px-2.5 py-1 rounded text-xs">
                        Call
                      </a>
                    </td>
                  </tr>
                ))}
                {annualDue.length === 0 && (
                  <tr>
                    <td colSpan={7} className="p-4 text-slate-500">None due</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </div>
  );
}
