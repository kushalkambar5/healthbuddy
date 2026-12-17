'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Navbar } from '@/components/Navbar';
import { PART_B_SYMPTOMS } from '@/lib/clinical/scoring';

interface VillageOption {
  id: string;
  name: string;
}

export default function AshaRegisterPage() {
  const uid = useId();
  const router = useRouter();
  const [villages, setVillages] = useState<VillageOption[]>([]);
  const [patient, setPatient] = useState({
    fullName: '',
    dob: '',
    sex: 'FEMALE' as 'MALE' | 'FEMALE' | 'OTHER',
    phoneNo: '',
    householdCode: '',
    abhaId: '',
    villageId: '',
  });
  const [cbac, setCbac] = useState({
    tobaccoScore: 0 as 0 | 1 | 2,
    alcoholScore: 0 as 0 | 1,
    waistCm: '84',
    physicalActivityScore: 0 as 0 | 1,
    familyHistoryScore: 0 as 0 | 2,
    partBChecked: [] as string[],
    partBNotes: '',
  });
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const submittingRef = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/catchment/meta', { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const list: VillageOption[] = d?.villages ?? [];
        setVillages(list);
        if (list.length > 0) {
          setPatient((prev) => ({ ...prev, villageId: list[0].id }));
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  function toggleSymptom(label: string) {
    setCbac((prev) => ({
      ...prev,
      partBChecked: prev.partBChecked.includes(label)
        ? prev.partBChecked.filter((x) => x !== label)
        : [...prev.partBChecked, label],
    }));
  }

  async function registerPatient(e: React.FormEvent) {
    e.preventDefault();
    if (submittingRef.current) return;
    submittingRef.current = true;
    setErr('');
    setSaving(true);

    const hasRedFlag = cbac.partBChecked.length > 0;
    const combinedNotes = [cbac.partBChecked.join('; '), cbac.partBNotes.trim()].filter(Boolean).join(' - ');

    try {
      const res = await fetch('/api/patients', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: patient.fullName.trim(),
          dob: patient.dob,
          sex: patient.sex,
          phoneNo: patient.phoneNo.trim(),
          householdCode: patient.householdCode.trim() || null,
          abhaId: patient.abhaId.trim() || null,
          villageId: patient.villageId,
          preferredLanguage: 'en',
          cbac: {
            tobaccoScore: cbac.tobaccoScore,
            alcoholScore: cbac.alcoholScore,
            waistCm: cbac.waistCm ? Number(cbac.waistCm) : null,
            physicalActivityScore: cbac.physicalActivityScore,
            familyHistoryScore: cbac.familyHistoryScore,
            partBRedFlag: hasRedFlag,
            partBSymptomsNotes: combinedNotes || null,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        submittingRef.current = false;
        setSaving(false);
        setErr(data.error || 'Could not register patient');
        return;
      }

      router.replace('/asha/households');
    } catch {
      submittingRef.current = false;
      setSaving(false);
      setErr('Request failed');
    }
  }

  return (
    <>
      <Navbar />
      <main className="max-w-3xl mx-auto p-6 space-y-5">
        <h1 className="text-xl font-bold">Register Patient &amp; Fill CBAC</h1>

        {err && <div role="alert" className="p-3 bg-red-50 border border-red-300 text-red-700 text-sm rounded">{err}</div>}

        <form onSubmit={registerPatient} className="bg-white border p-5 rounded space-y-5 text-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor={`${uid}-name`} className="block mb-1 font-medium">Full Name *</label>
              <input id={`${uid}-name`} value={patient.fullName} onChange={(e) => setPatient((p) => ({ ...p, fullName: e.target.value }))} className="w-full border p-2 rounded" required />
            </div>
            <div>
              <label htmlFor={`${uid}-dob`} className="block mb-1 font-medium">DOB (age 30+) *</label>
              <input id={`${uid}-dob`} type="date" value={patient.dob} onChange={(e) => setPatient((p) => ({ ...p, dob: e.target.value }))} className="w-full border p-2 rounded" required />
            </div>
            <div>
              <label htmlFor={`${uid}-sex`} className="block mb-1 font-medium">Sex</label>
              <select id={`${uid}-sex`} value={patient.sex} onChange={(e) => setPatient((p) => ({ ...p, sex: e.target.value as 'MALE' | 'FEMALE' | 'OTHER' }))} className="w-full border p-2 rounded">
                <option value="FEMALE">Female</option>
                <option value="MALE">Male</option>
                <option value="OTHER">Other</option>
              </select>
            </div>
            <div>
              <label htmlFor={`${uid}-phone`} className="block mb-1 font-medium">Phone No *</label>
              <input id={`${uid}-phone`} value={patient.phoneNo} onChange={(e) => setPatient((p) => ({ ...p, phoneNo: e.target.value }))} placeholder="9845001122" className="w-full border p-2 rounded" required />
            </div>
            <div>
              <label htmlFor={`${uid}-village`} className="block mb-1 font-medium">Village *</label>
              <select id={`${uid}-village`} value={patient.villageId} onChange={(e) => setPatient((p) => ({ ...p, villageId: e.target.value }))} className="w-full border p-2 rounded" required>
                {villages.map((v) => (
                  <option key={v.id} value={v.id}>{v.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor={`${uid}-hh`} className="block mb-1 font-medium">Household Code</label>
              <input id={`${uid}-hh`} value={patient.householdCode} onChange={(e) => setPatient((p) => ({ ...p, householdCode: e.target.value }))} placeholder="MUT-HH-21" className="w-full border p-2 rounded" />
            </div>
            <div>
              <label htmlFor={`${uid}-abha`} className="block mb-1 font-medium">ABHA ID (optional)</label>
              <input id={`${uid}-abha`} value={patient.abhaId} onChange={(e) => setPatient((p) => ({ ...p, abhaId: e.target.value }))} className="w-full border p-2 rounded" />
            </div>
          </div>

          <div className="border-t pt-4 space-y-3">
            <h2 className="font-bold text-base">CBAC Part A</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor={`${uid}-tobacco`} className="block mb-1 font-medium">Tobacco</label>
                <select id={`${uid}-tobacco`} value={cbac.tobaccoScore} onChange={(e) => setCbac((c) => ({ ...c, tobaccoScore: Number(e.target.value) as 0 | 1 | 2 }))} className="w-full border p-2 rounded">
                  <option value={0}>Never (0)</option>
                  <option value={1}>Past / Sometimes (1)</option>
                  <option value={2}>Daily (2)</option>
                </select>
              </div>
              <div>
                <label htmlFor={`${uid}-alcohol`} className="block mb-1 font-medium">Alcohol daily?</label>
                <select id={`${uid}-alcohol`} value={cbac.alcoholScore} onChange={(e) => setCbac((c) => ({ ...c, alcoholScore: Number(e.target.value) as 0 | 1 }))} className="w-full border p-2 rounded">
                  <option value={0}>No (0)</option>
                  <option value={1}>Yes (1)</option>
                </select>
              </div>
              <div>
                <label htmlFor={`${uid}-waist`} className="block mb-1 font-medium">Waist (cm)</label>
                <input id={`${uid}-waist`} type="number" step="0.5" value={cbac.waistCm} onChange={(e) => setCbac((c) => ({ ...c, waistCm: e.target.value }))} className="w-full border p-2 rounded" />
              </div>
              <div>
                <label htmlFor={`${uid}-activity`} className="block mb-1 font-medium">Physical Activity</label>
                <select id={`${uid}-activity`} value={cbac.physicalActivityScore} onChange={(e) => setCbac((c) => ({ ...c, physicalActivityScore: Number(e.target.value) as 0 | 1 }))} className="w-full border p-2 rounded">
                  <option value={0}>150+ min/week (0)</option>
                  <option value={1}>Less than 150 min/week (1)</option>
                </select>
              </div>
              <div>
                <label htmlFor={`${uid}-family`} className="block mb-1 font-medium">Family History (BP/Sugar/Heart)</label>
                <select id={`${uid}-family`} value={cbac.familyHistoryScore} onChange={(e) => setCbac((c) => ({ ...c, familyHistoryScore: Number(e.target.value) as 0 | 2 }))} className="w-full border p-2 rounded">
                  <option value={0}>No (0)</option>
                  <option value={2}>Yes (2)</option>
                </select>
              </div>
            </div>
          </div>

          <div className="border-t pt-4 space-y-2">
            <h2 className="font-bold text-base">CBAC Part B (Red Flag Symptoms)</h2>
            {PART_B_SYMPTOMS.map((s) => (
              <label key={s.id} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={cbac.partBChecked.includes(s.label)}
                  onChange={() => toggleSymptom(s.label)}
                />
                <span>{s.label}</span>
              </label>
            ))}
            <input
              aria-label="Other symptom notes"
              value={cbac.partBNotes}
              onChange={(e) => setCbac((c) => ({ ...c, partBNotes: e.target.value }))}
              placeholder="Other symptom notes (optional)"
              className="w-full border p-2 rounded mt-2"
            />
          </div>

          <button type="submit" disabled={saving} className="bg-blue-600 text-white px-4 py-2 rounded disabled:opacity-50 disabled:cursor-not-allowed">
            {saving ? 'Saving...' : 'Register & Save CBAC'}
          </button>
        </form>
      </main>
    </>
  );
}
