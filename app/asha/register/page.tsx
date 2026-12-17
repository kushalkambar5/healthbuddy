'use client';

import {useEffect,useState} from 'react';
import {Navbar} from '@/components/Navbar';
import {PART_B_SYMPTOMS} from '@/lib/clinical/scoring';

interface VillageOption {
  id: string;
  name: string;
}

export default function AshaRegisterPage(){
  const [villages,setVillages] = useState<VillageOption[]>([]);
  const [fullName,setFullName] = useState('');
  const [dob,setDob] = useState('');
  const [sex,setSex] = useState<'MALE' | 'FEMALE' | 'OTHER'>('FEMALE');
  const [phoneNo,setPhoneNo] = useState('');
  const [householdCode,setHouseholdCode] = useState('');
  const [abhaId,setAbhaId] = useState('');
  const [villageId,setVillageId] = useState('');
  const [preferredLanguage,setPreferredLanguage] = useState<'en' | 'kn' | 'mr'>('kn');

  const [tobaccoScore,setTobaccoScore] = useState<0 | 1 | 2>(0);
  const [alcoholScore,setAlcoholScore] = useState<0 | 1>(0);
  const [waistCm,setWaistCm] = useState('84');
  const [physicalActivityScore,setPhysicalActivityScore] = useState<0 | 1>(0);
  const [familyHistoryScore,setFamilyHistoryScore] = useState<0 | 2>(0);
  const [partBChecked,setPartBChecked] = useState<string[]>([]);
  const [partBNotes,setPartBNotes] = useState('');

  const [err,setErr] = useState('');
  const [saving,setSaving] = useState(false);
  const [savedRes,setSavedRes] = useState<{
    patientName: string;
    cbacScore: number;
    isHighRisk: boolean;
    referralCode: string | null;
  } | null>(null);

  useEffect(() => {
    fetch('/api/catchment/meta')
      .then((r) => r.json())
      .then((d) => {
        const list: VillageOption[] = d.villages ?? [];
        setVillages(list);
        if(list.length > 0) setVillageId(list[0].id);
      })
      .catch(() => {});
  },[]);

  function toggleSymptom(label: string){
    setPartBChecked((prev) => (prev.includes(label) ? prev.filter((x) => x !== label) : [...prev,label]));
  }

  async function handleSubmit(e: React.FormEvent){
    e.preventDefault();
    setErr('');
    setSavedRes(null);
    setSaving(true);

    const hasRedFlag = partBChecked.length > 0;
    const combinedNotes = [partBChecked.join('; '),partBNotes.trim()].filter(Boolean).join(' - ');

    try {
      const res = await fetch('/api/patients',{
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          fullName: fullName.trim(),
          dob,
          sex,
          phoneNo: phoneNo.trim(),
          householdCode: householdCode.trim() || null,
          abhaId: abhaId.trim() || null,
          villageId,
          preferredLanguage,
          cbac: {
            tobaccoScore,
            alcoholScore,
            waistCm: waistCm ? Number(waistCm) : null,
            physicalActivityScore,
            familyHistoryScore,
            partBRedFlag: hasRedFlag,
            partBSymptomsNotes: combinedNotes || null,
          },
        }),
      });
      const data = await res.json();
      setSaving(false);
      if(!res.ok){
        setErr(data.error || 'Could not register patient');
        return;
      }

      setSavedRes({
        patientName: data.patient.fullName,
        cbacScore: data.cbac?.cbacScore ?? 0,
        isHighRisk: Boolean(data.cbac?.isHighRisk),
        referralCode: data.referral?.referralCode ?? null,
      });
      setFullName('');
      setDob('');
      setPhoneNo('');
      setHouseholdCode('');
      setAbhaId('');
      setPartBChecked([]);
      setPartBNotes('');
    } catch {
      setSaving(false);
      setErr('Request failed');
    }
  }

  return (
    <div>
      <Navbar />
      <main className="max-w-3xl mx-auto p-6 space-y-5">
        <h1 className="text-xl font-bold">Register Patient &amp; Fill CBAC</h1>

        {err && <div className="p-3 bg-red-50 border border-red-300 text-red-700 text-sm rounded">{err}</div>}

        {savedRes && (
          <div className="p-4 bg-green-50 border border-green-300 text-green-900 text-sm rounded space-y-1">
            <div className="font-bold">Registered: {savedRes.patientName}</div>
            <div>
              CBAC Score: {savedRes.cbacScore} ({savedRes.isHighRisk ? 'High Risk (>4)' : 'Lower Risk'})
            </div>
            {savedRes.referralCode && (
              <div>Urgent PHC Referral Generated: {savedRes.referralCode}</div>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="bg-white border p-5 rounded space-y-5 text-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block mb-1 font-medium">Full Name *</label>
              <input value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full border p-2 rounded" required />
            </div>
            <div>
              <label className="block mb-1 font-medium">DOB (age 30+) *</label>
              <input type="date" value={dob} onChange={(e) => setDob(e.target.value)} className="w-full border p-2 rounded" required />
            </div>
            <div>
              <label className="block mb-1 font-medium">Sex</label>
              <select value={sex} onChange={(e) => setSex(e.target.value as 'MALE' | 'FEMALE' | 'OTHER')} className="w-full border p-2 rounded">
                <option value="FEMALE">Female</option>
                <option value="MALE">Male</option>
                <option value="OTHER">Other</option>
              </select>
            </div>
            <div>
              <label className="block mb-1 font-medium">Phone No *</label>
              <input value={phoneNo} onChange={(e) => setPhoneNo(e.target.value)} placeholder="9845001122" className="w-full border p-2 rounded" required />
            </div>
            <div>
              <label className="block mb-1 font-medium">Village *</label>
              <select value={villageId} onChange={(e) => setVillageId(e.target.value)} className="w-full border p-2 rounded" required>
                {villages.map((v) => (
                  <option key={v.id} value={v.id}>{v.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block mb-1 font-medium">Language</label>
              <select value={preferredLanguage} onChange={(e) => setPreferredLanguage(e.target.value as 'en' | 'kn' | 'mr')} className="w-full border p-2 rounded">
                <option value="kn">Kannada</option>
                <option value="mr">Marathi</option>
                <option value="en">English</option>
              </select>
            </div>
            <div>
              <label className="block mb-1 font-medium">Household Code</label>
              <input value={householdCode} onChange={(e) => setHouseholdCode(e.target.value)} placeholder="MUT-HH-21" className="w-full border p-2 rounded" />
            </div>
            <div>
              <label className="block mb-1 font-medium">ABHA ID (optional)</label>
              <input value={abhaId} onChange={(e) => setAbhaId(e.target.value)} className="w-full border p-2 rounded" />
            </div>
          </div>

          <div className="border-t pt-4 space-y-3">
            <h2 className="font-bold text-base">CBAC Part A</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block mb-1 font-medium">Tobacco</label>
                <select value={tobaccoScore} onChange={(e) => setTobaccoScore(Number(e.target.value) as 0 | 1 | 2)} className="w-full border p-2 rounded">
                  <option value={0}>Never (0)</option>
                  <option value={1}>Past / Sometimes (1)</option>
                  <option value={2}>Daily (2)</option>
                </select>
              </div>
              <div>
                <label className="block mb-1 font-medium">Alcohol daily?</label>
                <select value={alcoholScore} onChange={(e) => setAlcoholScore(Number(e.target.value) as 0 | 1)} className="w-full border p-2 rounded">
                  <option value={0}>No (0)</option>
                  <option value={1}>Yes (1)</option>
                </select>
              </div>
              <div>
                <label className="block mb-1 font-medium">Waist (cm)</label>
                <input type="number" step="0.5" value={waistCm} onChange={(e) => setWaistCm(e.target.value)} className="w-full border p-2 rounded" />
              </div>
              <div>
                <label className="block mb-1 font-medium">Physical Activity</label>
                <select value={physicalActivityScore} onChange={(e) => setPhysicalActivityScore(Number(e.target.value) as 0 | 1)} className="w-full border p-2 rounded">
                  <option value={0}>150+ min/week (0)</option>
                  <option value={1}>Less than 150 min/week (1)</option>
                </select>
              </div>
              <div>
                <label className="block mb-1 font-medium">Family History (BP/Sugar/Heart)</label>
                <select value={familyHistoryScore} onChange={(e) => setFamilyHistoryScore(Number(e.target.value) as 0 | 2)} className="w-full border p-2 rounded">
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
                  checked={partBChecked.includes(s.label)}
                  onChange={() => toggleSymptom(s.label)}
                />
                <span>{s.label}</span>
              </label>
            ))}
            <input
              value={partBNotes}
              onChange={(e) => setPartBNotes(e.target.value)}
              placeholder="Other symptom notes (optional)"
              className="w-full border p-2 rounded mt-2"
            />
          </div>

          <button type="submit" disabled={saving} className="bg-blue-600 text-white px-4 py-2 rounded">
            {saving ? 'Saving...' : 'Register & Save CBAC'}
          </button>
        </form>
      </main>
    </div>
  );
}
