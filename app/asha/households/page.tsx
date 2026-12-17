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

export default function AshaHouseholdsPage() {
  const [rows, setRows] = useState<PatientRow[]>([]);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ALL');
  const [loading, setLoading] = useState(true);

  function loadList(q: string, st: string) {
    setLoading(true);
    fetch(buildPatientQuery(q, st))
      .then((r) => r.json())
      .then((d) => setRows(d.patients ?? []))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    let active = true;
    fetch(buildPatientQuery('', 'ALL'))
      .then((r) => r.json())
      .then((d) => {
        if (active) setRows(d.patients ?? []);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div>
      <Navbar />
      <main className="max-w-6xl mx-auto p-6 space-y-4">
        <h1 className="text-xl font-bold">Households &amp; Registered Adults</h1>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            loadList(search, status);
          }}
          className="flex flex-wrap gap-2 text-sm"
        >
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, phone or household"
            className="border bg-white p-2 rounded w-64"
          />
          <select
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
                    {loading ? 'Loading...' : 'No records found'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </main>
    </div>
  );
}
