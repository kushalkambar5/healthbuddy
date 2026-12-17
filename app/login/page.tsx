'use client';

import { Suspense, useEffect, useId, useState } from 'react';
import { signIn } from 'next-auth/react';
import { useRouter, useSearchParams } from 'next/navigation';
import { getPortalPathForRole } from '@/lib/auth/roles';

interface Member {
  id: string;
  fullName: string;
  dob: string;
  sex: string;
  careStatus: string;
  villageName: string;
  aamName: string;
}

interface DemoState {
  enabled: boolean;
  staff: { id: string; fullName: string; role: string; phoneNo: string; facilityName: string }[];
  patients: { id: string; fullName: string; phoneNo: string; dob: string; careStatus: string; villageName: string }[];
}

function LoginForm() {
  const uid = useId();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [tab, setTab] = useState<'staff' | 'patient'>(
    searchParams.get('tab') === 'patient' ? 'patient' : 'staff',
  );

  const [staffPhone, setStaffPhone] = useState('');
  const [staffPass, setStaffPass] = useState('');
  const [ptPhone, setPtPhone] = useState('');
  const [ptDob, setPtDob] = useState('');
  const [members, setMembers] = useState<Member[]>([]);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);
  const [demo, setDemo] = useState<DemoState>({ enabled: false, staff: [], patients: [] });

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/auth/demo-accounts', { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.enabled) {
          setDemo({
            enabled: true,
            staff: d.staff ?? [],
            patients: d.patients ?? [],
          });
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  async function doStaffLogin(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    setLoading(true);
    const res = await signIn('staff-credentials', {
      phoneNo: staffPhone.trim(),
      password: staffPass,
      redirect: false,
    });
    setLoading(false);
    if (!res?.ok) {
      setErr('Wrong phone or password');
      return;
    }
    const sRes = await fetch('/api/auth/session');
    const sData = await sRes.json();
    router.push(getPortalPathForRole(sData?.user?.role ?? 'ASHA'));
    router.refresh();
  }

  async function quickStaffLogin(phoneNo: string, role: string) {
    setErr('');
    setLoading(true);
    const res = await signIn('staff-credentials', {
      phoneNo,
      demoMode: 'true',
      redirect: false,
    });
    setLoading(false);
    if (!res?.ok) {
      setErr('Demo login failed');
      return;
    }
    router.push(getPortalPathForRole(role));
    router.refresh();
  }

  async function doPatientSignIn(phoneNo: string, dob: string, patientId: string) {
    setErr('');
    setLoading(true);
    const res = await signIn('patient-credentials', {
      phoneNo,
      dob,
      patientId,
      redirect: false,
    });
    setLoading(false);
    if (!res?.ok) {
      setErr('Could not sign in as patient');
      return;
    }
    router.push('/patient');
    router.refresh();
  }

  async function doPatientLookup(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    setMembers([]);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/patient-lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phoneNo: ptPhone.trim(),
          dob: ptDob || undefined,
        }),
      });
      const data = await res.json();
      setLoading(false);
      if (!res.ok) {
        setErr(data.error || 'Patient not found');
        return;
      }
      const matched: Member[] = data.matched ?? [];
      if (matched.length === 1 && !data.isSharedPhone) {
        await doPatientSignIn(ptPhone.trim(), matched[0].dob, matched[0].id);
        return;
      }
      setMembers(data.householdMembers ?? matched);
    } catch {
      setLoading(false);
      setErr('Lookup failed');
    }
  }

  return (
    <main className="max-w-lg mx-auto my-10 p-6 bg-white border rounded">
      <h1 className="text-xl font-bold mb-4">HealthBuddy Login</h1>

      <div className="flex gap-2 mb-4 text-sm">
        <button
          type="button"
          aria-pressed={tab === 'staff'}
          onClick={() => {
            setTab('staff');
            setErr('');
          }}
          className={`px-3 py-1.5 rounded border ${tab === 'staff' ? 'bg-blue-600 text-white border-blue-600' : 'bg-slate-50'}`}
        >
          Staff Login
        </button>
        <button
          type="button"
          aria-pressed={tab === 'patient'}
          onClick={() => {
            setTab('patient');
            setErr('');
          }}
          className={`px-3 py-1.5 rounded border ${tab === 'patient' ? 'bg-blue-600 text-white border-blue-600' : 'bg-slate-50'}`}
        >
          Patient Login
        </button>
      </div>

      {err && <div role="alert" className="mb-3 p-2 bg-red-50 border border-red-300 text-red-700 text-sm rounded">{err}</div>}

      {tab === 'staff' ? (
        <form onSubmit={doStaffLogin} className="space-y-3 text-sm">
          <div>
            <label htmlFor={`${uid}-staff-phone`} className="block mb-1 font-medium">Phone No</label>
            <input
              id={`${uid}-staff-phone`}
              type="text"
              value={staffPhone}
              onChange={(e) => setStaffPhone(e.target.value)}
              placeholder="9000000001"
              className="w-full border p-2 rounded"
              required
            />
          </div>
          <div>
            <label htmlFor={`${uid}-staff-pass`} className="block mb-1 font-medium">Password</label>
            <input
              id={`${uid}-staff-pass`}
              type="password"
              value={staffPass}
              onChange={(e) => setStaffPass(e.target.value)}
              className="w-full border p-2 rounded"
              required
            />
          </div>
          <button type="submit" disabled={loading} className="bg-blue-600 text-white px-4 py-2 rounded">
            {loading ? 'Signing in...' : 'Login'}
          </button>
        </form>
      ) : (
        <div className="space-y-3 text-sm">
          <form onSubmit={doPatientLookup} className="space-y-3">
            <div>
              <label htmlFor={`${uid}-pt-phone`} className="block mb-1 font-medium">Phone No</label>
              <input
                id={`${uid}-pt-phone`}
                type="text"
                value={ptPhone}
                onChange={(e) => setPtPhone(e.target.value)}
                placeholder="9845011223"
                className="w-full border p-2 rounded"
                required
              />
            </div>
            <div>
              <label htmlFor={`${uid}-pt-dob`} className="block mb-1 font-medium">DOB (optional if shared phone)</label>
              <input
                id={`${uid}-pt-dob`}
                type="date"
                value={ptDob}
                onChange={(e) => setPtDob(e.target.value)}
                className="w-full border p-2 rounded"
              />
            </div>
            <button type="submit" disabled={loading} className="bg-blue-600 text-white px-4 py-2 rounded">
              {loading ? 'Checking...' : 'Find My Profile'}
            </button>
          </form>

          {members.length > 0 && (
            <div className="border-t pt-3">
              <p className="font-medium mb-2">Select family member:</p>
              <div className="space-y-2">
                {members.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => doPatientSignIn(ptPhone.trim(), m.dob, m.id)}
                    className="w-full text-left border p-2 rounded hover:bg-slate-50"
                  >
                    <div className="font-medium">{m.fullName}</div>
                    <div className="text-xs text-slate-600">
                      DOB: {m.dob} · {m.villageName} · {m.careStatus}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {demo.enabled && (
        <div className="mt-6 border-t pt-4">
          <p className="text-xs font-bold text-slate-500 uppercase mb-2">Demo Quick Login</p>
          <div className="flex flex-wrap gap-2 mb-3">
            {demo.staff.map((s) => (
              <button
                key={s.id}
                type="button"
                disabled={loading}
                onClick={() => quickStaffLogin(s.phoneNo, s.role)}
                className="text-xs border px-2.5 py-1 rounded bg-slate-50 hover:bg-slate-100"
              >
                {s.role}: {s.fullName.split(' ')[0]}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {demo.patients.map((p) => (
              <button
                key={p.id}
                type="button"
                disabled={loading}
                onClick={() => doPatientSignIn(p.phoneNo, p.dob, p.id)}
                className="text-xs border px-2.5 py-1 rounded bg-slate-50 hover:bg-slate-100"
              >
                Patient: {p.fullName}
              </button>
            ))}
          </div>
        </div>
      )}
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm">Loading login...</div>}>
      <LoginForm />
    </Suspense>
  );
}
