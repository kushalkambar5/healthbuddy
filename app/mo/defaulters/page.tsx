'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { DropoutResolveForm } from '@/components/DropoutResolveForm';
import { Navbar } from '@/components/Navbar';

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
  reasonBreakdown: { code: string; label: string; count: number }[];
  stockoutAlerts: { id: string; patientName: string; villageName: string; aamFacilityName: string; notes: string | null }[];
  villageBreakdown: { villageId: string; villageName: string; aamFacilityName: string; registered: number; activeCare: number; bpControlPct: number }[];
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

export default function MoDefaultersPage() {
  const [analytics, setAnalytics] = useState<DashboardData | null>(null);
  const [defaulters, setDefaulters] = useState<DefaulterTask[]>([]);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const syncingRef = useRef(false);

  function loadAll() {
    setError('');
    Promise.all([
      fetch('/api/analytics/mo-dashboard').then((r) => {
        if (!r.ok) throw new Error('Failed to load analytics');
        return r.json();
      }),
      fetch('/api/queues/followup').then((r) => {
        if (!r.ok) throw new Error('Failed to load defaulters');
        return r.json();
      }),
    ])
      .then(([d, q3]) => {
        setAnalytics(d);
        setDefaulters(q3.defaulter_90_plus ?? []);
      })
      .catch(() => setError('Could not load defaulters or district analytics'));
  }

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      fetch('/api/analytics/mo-dashboard', { signal: controller.signal }).then((r) => {
        if (!r.ok) throw new Error('Failed to load analytics');
        return r.json();
      }),
      fetch('/api/queues/followup', { signal: controller.signal }).then((r) => {
        if (!r.ok) throw new Error('Failed to load defaulters');
        return r.json();
      }),
    ])
      .then(([d, q3]) => {
        setAnalytics(d);
        setDefaulters(q3.defaulter_90_plus ?? []);
      })
      .catch((err) => {
        if (err?.name !== 'AbortError') setError('Could not load defaulters or district analytics');
      });
    return () => controller.abort();
  }, []);

  async function syncNow() {
    if (syncingRef.current) return;
    syncingRef.current = true;
    setSyncing(true);
    setMsg('');
    try {
      const res = await fetch('/api/system/sync-overdue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      if (res.ok) {
        const d = await res.json();
        setMsg(`Synced: ${d.summary?.referralsMarkedOverdue ?? 0} refs overdue, ${d.summary?.day90TasksActive ?? 0} 90d+ tasks`);
        loadAll();
      } else {
        const d = await res.json().catch(() => ({}));
        setMsg(d.error || 'Failed to sync overdue tasks');
      }
    } catch {
      setMsg('Failed to sync overdue tasks');
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  }

  return (
    <>
      <Navbar />
      <main className="max-w-6xl mx-auto p-6 space-y-6 text-sm">
        <div className="flex flex-wrap justify-between items-center gap-2">
          <h1 className="text-xl font-bold">MO Defaulters &amp; District Analytics</h1>
          <div className="flex gap-2">
            <button type="button" onClick={syncNow} disabled={syncing} className="bg-blue-600 text-white px-3 py-1.5 rounded text-xs disabled:opacity-50 disabled:cursor-not-allowed">
              {syncing ? 'Syncing...' : 'Sync Overdue Tasks'}
            </button>
            <Link href="/mo" className="border bg-white px-3 py-1.5 rounded text-xs">Back to Queue 2</Link>
          </div>
        </div>

        {error && <div role="alert" className="p-3 bg-red-50 border border-red-300 text-red-700 rounded">{error}</div>}
        {msg && <div className="p-3 bg-blue-50 border border-blue-200 rounded">{msg}</div>}

        {analytics && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <div className="bg-white border p-3 rounded">
                <div className="text-xs text-slate-500">Registered</div>
                <div className="text-xl font-bold">{analytics.kpis.totalRegistered}</div>
              </div>
              <div className="bg-white border p-3 rounded">
                <div className="text-xs text-slate-500">Screened %</div>
                <div className="text-xl font-bold">{analytics.kpis.screenedPct}%</div>
              </div>
              <div className="bg-white border p-3 rounded">
                <div className="text-xs text-slate-500">Active Care</div>
                <div className="text-xl font-bold">{analytics.kpis.activeCareCount}</div>
              </div>
              <div className="bg-white border p-3 rounded">
                <div className="text-xs text-slate-500">BP Control</div>
                <div className="text-xl font-bold">{analytics.kpis.bpControlRatePct}%</div>
              </div>
              <div className="bg-white border p-3 rounded">
                <div className="text-xs text-slate-500">Sugar Control</div>
                <div className="text-xl font-bold">{analytics.kpis.glucoseControlRatePct}%</div>
              </div>
              <div className="bg-white border p-3 rounded">
                <div className="text-xs text-slate-500">Organ Checks Due</div>
                <div className="text-xl font-bold">{analytics.kpis.overdueOrganChecksCount}</div>
              </div>
            </div>

            {analytics.stockoutAlerts.length > 0 && (
              <div className="bg-amber-50 border border-amber-300 p-4 rounded space-y-1">
                <div className="font-bold">Medicine Stockout Alerts ({analytics.stockoutAlerts.length})</div>
                {analytics.stockoutAlerts.map((a) => (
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
                    {analytics.villageBreakdown.map((v) => (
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
                    {analytics.reasonBreakdown.map((r) => (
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
                  <Link href={`/mo/patients/${d.patientId}?from=defaulters`} className="border px-2.5 py-1 rounded text-xs">Chart</Link>
                  <button type="button" onClick={() => setOpenId(openId === d.taskId ? null : d.taskId)} className="bg-blue-600 text-white px-2.5 py-1 rounded text-xs">
                    Resolve
                  </button>
                </div>
              </div>
              {openId === d.taskId && (
                <DropoutResolveForm
                  taskId={d.taskId}
                  onSaved={() => {
                    setOpenId(null);
                    setMsg('Defaulter task updated');
                    loadAll();
                  }}
                  onError={setMsg}
                />
              )}
            </div>
          ))}
          {defaulters.length === 0 && <div className="bg-white border p-4 rounded text-slate-500">No 90+ day defaulters</div>}
        </section>
      </main>
    </>
  );
}
