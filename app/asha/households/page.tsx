'use client';

import { useEffect, useState } from 'react';
import { Navbar } from '@/components/Navbar';

interface PatientRow {
  id: string;
  fullName: string;
  age: number;
  sex: string;
  phoneNo: string;
  householdCode: string | null;
  villageName: string;
  careStatus: string;
  latestCbac: { cbacScore: number; isHighRisk: boolean } | null;
  latestScreening: { finalSbp: number; finalDbp: number; rbsMgDl: number } | null;
}

function buildPatientQuery(q: string, st: string) {
  const params = new URLSearchParams();
  if (q.trim()) params.set('search', q.trim());
  if (st !== 'ALL') params.set('status', st);
  return `/api/patients?${params.toString()}`;
}

function PatientTable({
  rows,
  loading,
  emptyText,
}: {
  rows: PatientRow[];
  loading: boolean;
  emptyText: string;
}) {
  return (
    <div className="bg-white border rounded overflow-x-auto">
      <table className="w-full text-sm text-left">
        <thead className="bg-slate-50 border-b">
          <tr>
            <th className="p-3">Name</th>
            <th className="p-3">Age / Sex</th>
            <th className="p-3">Phone</th>
            <th className="p-3">Village</th>
            <th className="p-3">Status</th>
            <th className="p-3">CBAC</th>
            <th className="p-3">Last Screening</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.id} className="border-b last:border-0">
              <td className="p-3 font-medium">
                {p.fullName}
                {p.householdCode && <div className="text-xs text-slate-500">{p.householdCode}</div>}
              </td>
              <td className="p-3">{p.age} / {p.sex}</td>
              <td className="p-3 whitespace-nowrap">
                {p.phoneNo}{' '}
                <a href={`tel:${p.phoneNo}`} className="border border-green-600 text-green-700 px-2 py-0.5 rounded text-xs ml-1">
                  Call
                </a>
              </td>
              <td className="p-3">{p.villageName}</td>
              <td className="p-3">{p.careStatus}</td>
              <td className="p-3">
                {p.latestCbac ? `${p.latestCbac.cbacScore}/10` : '-'}
              </td>
              <td className="p-3">
                {p.latestScreening
                  ? `${p.latestScreening.finalSbp}/${p.latestScreening.finalDbp} · RBS ${p.latestScreening.rbsMgDl}`
                  : '-'}
              </td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={7} className="p-4 text-slate-500">
                {loading ? 'Loading...' : emptyText}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export default function AshaHouseholdsPage() {
  const [rows, setRows] = useState<PatientRow[]>([]);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  function loadList(q: string, st: string) {
    setLoading(true);
    setError('');
    fetch(buildPatientQuery(q, st))
      .then((r) => {
        if (!r.ok) throw new Error('Failed to load patients');
        return r.json();
      })
      .then((d) => setRows(d.patients ?? []))
      .catch(() => setError('Could not load household list'))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    const controller = new AbortController();
    fetch(buildPatientQuery('', 'ALL'), { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw new Error('Failed to load patients');
        return r.json();
      })
      .then((d) => setRows(d.patients ?? []))
      .catch((err) => {
        if (err?.name !== 'AbortError') setError('Could not load household list');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  const otherRows = rows.filter((p) => p.careStatus !== 'NORMAL');
  const normalRows = rows.filter((p) => p.careStatus === 'NORMAL');

  return (
    <>
      <Navbar />
      <main className="max-w-6xl mx-auto p-6 space-y-6">
        <h1 className="text-xl font-bold">Households &amp; Registered Adults</h1>

        {error && <div role="alert" className="p-3 bg-red-50 border border-red-300 text-red-700 text-sm rounded">{error}</div>}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            loadList(search, status);
          }}
          className="flex flex-wrap gap-2 text-sm"
        >
          <input
            aria-label="Search name, phone or household"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, phone or household"
            className="border bg-white p-2 rounded w-64"
          />
          <select
            aria-label="Filter by care status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              loadList(search, e.target.value);
            }}
            className="border bg-white p-2 rounded"
          >
            <option value="ALL">All Statuses</option>
            <option value="UNSCREENED">UNSCREENED</option>
            <option value="NORMAL">NORMAL</option>
            <option value="PRE_DISEASE">PRE_DISEASE</option>
            <option value="SUSPECTED">SUSPECTED</option>
            <option value="ACTIVE_CARE">ACTIVE_CARE</option>
          </select>
          <button type="submit" className="bg-blue-600 text-white px-3 py-2 rounded">
            Search
          </button>
        </form>

        {status !== 'NORMAL' && (
          <section className="space-y-2">
            <h2 className="font-bold text-base">Registered Adults ({otherRows.length})</h2>
            <PatientTable rows={otherRows} loading={loading} emptyText="No records found" />
          </section>
        )}

        {(status === 'ALL' || status === 'NORMAL') && (
          <section className="space-y-2">
            <h2 className="font-bold text-base">Normal — Cleared in Q1 / Stage-2 ({normalRows.length})</h2>
            <PatientTable rows={normalRows} loading={loading} emptyText="No normal patients" />
          </section>
        )}
      </main>
    </>
  );
}
