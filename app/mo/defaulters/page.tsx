'use client';

import {useEffect,useState} from 'react';
import Link from 'next/link';
import {Navbar} from '@/components/Navbar';
import {DROPOUT_REASONS} from '@/lib/clinical/rules';

interface DashboardData {
  kpis: {
    totalRegistered: number;
    screenedPct: number;
    activeCareCount: number;
    bpControlRatePct: number;
    glucoseControlRatePct: number;
    overdueOrganChecksCount: number;
    openDropoutsTotal: number;
  };
  reasonBreakdown: {code: string; label: string; count: number}[];
  stockoutAlerts: {id: string; patientName: string; villageName: string; aamFacilityName: string; notes: string | null}[];
  villageBreakdown: {villageId: string; villageName: string; aamFacilityName: string; registered: number; activeCare: number; bpControlPct: number}[];
}

interface DefaulterTask {
  taskId: string;
  patientId: string;
  fullName: string;
  age: number;
  villageName: string;
  phoneNo: string;
  daysOverdue: number;
}

export default function MoDefaultersPage(){
  const [ana,setAna] = useState<DashboardData | null>(null);
  const [defaulters,setDefaulters] = useState<DefaulterTask[]>([]);
  const [msg,setMsg] = useState('');
  const [openId,setOpenId] = useState<string | null>(null);
  const [reasonCode,setReasonCode] = useState<string>(DROPOUT_REASONS[0].code);
  const [notes,setNotes] = useState('');

  function loadAll(){
    Promise.all([
      fetch('/api/analytics/mo-dashboard').then((r) => r.json()),
      fetch('/api/queues/followup').then((r) => r.json()),
    ]).then(([d,q3]) => {
      setAna(d);
      setDefaulters(q3.defaulter_90_plus ?? []);
    });
  }

  useEffect(() => {
    loadAll();
  },[]);

  async function syncNow(){
    setMsg('');
    const res = await fetch('/api/system/sync-overdue',{method: 'POST',headers: {'Content-Type': 'application/json'},body: '{}'});
    if(res.ok){
      const d = await res.json();
      setMsg(`Synced: ${d.summary?.referralsMarkedOverdue ?? 0} refs overdue, ${d.summary?.day90TasksActive ?? 0} 90d+ tasks`);
      loadAll();
    }
  }

  async function resolveTask(taskId: string,status: 'RE_ENGAGED' | 'CLOSED'){
    const res = await fetch(`/api/dropout-tasks/${taskId}`,{
      method: 'PATCH',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({reasonCode,outreachNotes: notes.trim() || null,status}),
    });
    if(res.ok){
      setOpenId(null);
      setNotes('');
      setMsg('Defaulter task updated');
      loadAll();
    }
  }

  return (
    <div>
      <Navbar />
      <main className="max-w-6xl mx-auto p-6 space-y-6 text-sm">
        <div className="flex flex-wrap justify-between items-center gap-2">
          <h1 className="text-xl font-bold">MO Defaulters &amp; District Analytics</h1>
          <div className="flex gap-2">
            <button type="button" onClick={syncNow} className="bg-blue-600 text-white px-3 py-1.5 rounded text-xs">
              Sync Overdue Tasks
            </button>
            <Link href="/mo" className="border bg-white px-3 py-1.5 rounded text-xs">Back to Queue 2</Link>
          </div>
        </div>

        {msg && <div className="p-3 bg-blue-50 border border-blue-200 rounded">{msg}</div>}

        {ana && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <div className="bg-white border p-3 rounded">
                <div className="text-xs text-slate-500">Registered</div>
                <div className="text-xl font-bold">{ana.kpis.totalRegistered}</div>
              </div>
              <div className="bg-white border p-3 rounded">
                <div className="text-xs text-slate-500">Screened %</div>
                <div className="text-xl font-bold">{ana.kpis.screenedPct}%</div>
              </div>
              <div className="bg-white border p-3 rounded">
                <div className="text-xs text-slate-500">Active Care</div>
                <div className="text-xl font-bold">{ana.kpis.activeCareCount}</div>
              </div>
              <div className="bg-white border p-3 rounded">
                <div className="text-xs text-slate-500">BP Control</div>
                <div className="text-xl font-bold">{ana.kpis.bpControlRatePct}%</div>
              </div>
              <div className="bg-white border p-3 rounded">
                <div className="text-xs text-slate-500">Sugar Control</div>
                <div className="text-xl font-bold">{ana.kpis.glucoseControlRatePct}%</div>
              </div>
              <div className="bg-white border p-3 rounded">
                <div className="text-xs text-slate-500">Organ Checks Due</div>
                <div className="text-xl font-bold">{ana.kpis.overdueOrganChecksCount}</div>
              </div>
            </div>

            {ana.stockoutAlerts.length > 0 && (
              <div className="bg-amber-50 border border-amber-300 p-4 rounded space-y-1">
                <div className="font-bold">Medicine Stockout Alerts ({ana.stockoutAlerts.length})</div>
                {ana.stockoutAlerts.map((a) => (
                  <div key={a.id} className="text-xs">
                    {a.aamFacilityName} ({a.villageName}) · {a.patientName}: {a.notes}
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-white border rounded overflow-x-auto">
                <div className="p-3 font-bold border-b">Village Breakdown</div>
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b">
                    <tr>
                      <th className="p-2">Village</th>
                      <th className="p-2">Reg</th>
                      <th className="p-2">Active</th>
                      <th className="p-2">BP Control</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ana.villageBreakdown.map((v) => (
                      <tr key={v.villageId} className="border-b last:border-0">
                        <td className="p-2 font-medium">{v.villageName}</td>
                        <td className="p-2">{v.registered}</td>
                        <td className="p-2">{v.activeCare}</td>
                        <td className="p-2">{v.bpControlPct}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="bg-white border rounded overflow-x-auto">
                <div className="p-3 font-bold border-b">Dropout Reasons</div>
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b">
                    <tr>
                      <th className="p-2">Reason</th>
                      <th className="p-2">Count</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ana.reasonBreakdown.map((r) => (
                      <tr key={r.code} className="border-b last:border-0">
                        <td className="p-2">{r.label}</td>
                        <td className="p-2 font-bold">{r.count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        <section className="space-y-2">
          <h2 className="font-bold text-base">90+ Day Defaulters ({defaulters.length})</h2>
          {defaulters.map((d) => (
            <div key={d.taskId} className="bg-white border p-4 rounded space-y-2">
              <div className="flex flex-wrap justify-between gap-2">
                <div>
                  <span className="font-bold">{d.fullName}</span> ({d.age}y) · {d.villageName} · {d.phoneNo} · {d.daysOverdue} days overdue
                </div>
                <div className="flex gap-2">
                  <a href={`tel:${d.phoneNo}`} className="border border-green-600 text-green-700 px-2.5 py-1 rounded text-xs">Call</a>
                  <Link href={`/mo/patients/${d.patientId}`} className="border px-2.5 py-1 rounded text-xs">Chart</Link>
                  <button type="button" onClick={() => setOpenId(openId === d.taskId ? null : d.taskId)} className="bg-blue-600 text-white px-2.5 py-1 rounded text-xs">
                    Resolve
                  </button>
                </div>
              </div>
              {openId === d.taskId && (
                <div className="border-t pt-2 space-y-2">
                  <select value={reasonCode} onChange={(e) => setReasonCode(e.target.value)} className="w-full border p-1.5 rounded">
                    {DROPOUT_REASONS.map((r) => (
                      <option key={r.code} value={r.code}>{r.label}</option>
                    ))}
                  </select>
                  <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes" className="w-full border p-1.5 rounded" />
                  <div className="flex gap-2">
                    <button type="button" onClick={() => resolveTask(d.taskId,'RE_ENGAGED')} className="bg-blue-600 text-white px-3 py-1 rounded text-xs">Re-engaged</button>
                    <button type="button" onClick={() => resolveTask(d.taskId,'CLOSED')} className="border px-3 py-1 rounded text-xs">Close</button>
                  </div>
                </div>
              )}
            </div>
          ))}
          {defaulters.length === 0 && <div className="bg-white border p-4 rounded text-slate-500">No 90+ day defaulters</div>}
        </section>
      </main>
    </div>
  );
}
