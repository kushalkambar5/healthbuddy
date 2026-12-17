'use client';

import {useEffect,useState} from 'react';
import {Navbar} from '@/components/Navbar';
import type {MedicationItem} from '@/lib/clinical/rules';

type Lang = 'en' | 'kn' | 'mr';

const LABELS: Record<Lang,{title: string; meds: string; nextVisit: string; contacts: string; history: string}> = {
  en: {title: 'My Health Card',meds: 'Active Medicines',nextVisit: 'Next Checkup',contacts: 'Care Contacts',history: 'Past Readings'},
  kn: {title: 'ನನ್ನ ಆರೋಗ್ಯ ಕಾರ್ಡ್',meds: 'ಸಕ್ರಿಯ ಔಷಧಿಗಳು',nextVisit: 'ಮುಂದಿನ ತಪಾಸಣೆ',contacts: 'ಆರೋಗ್ಯ ಸಂಪರ್ಕಗಳು',history: 'ಹಿಂದಿನ ವರದಿಗಳು'},
  mr: {title: 'माझे आरोग्य कार्ड',meds: 'सध्याची औषधे',nextVisit: 'पुढील तपासणी',contacts: 'आरोग्य संपर्क',history: 'मागील नोंदी'},
};

interface PatientMeData {
  patient: {
    fullName: string;
    age: number;
    sex: string;
    phoneNo: string;
    abhaId: string | null;
    villageName: string;
    preferredLanguage: Lang;
    careStatus: string;
  };
  overallControlStatus: string;
  activePlan: {
    bpTargetSbp: number;
    bpTargetDbp: number;
    medications: MedicationItem[];
    nextFollowupDueDate: string;
  } | null;
  daysUntilNextVisit: number | null;
  trendPoints: {ts: number; dateLabel: string; sbp: number | null; dbp: number | null; glucose: number | null}[];
  contacts: {
    aamFacility: {name: string; address: string | null} | null;
    phcFacility: {name: string; address: string | null} | null;
    assignedAsha: {fullName: string; phoneNo: string} | null;
  };
  timeline: {id: string; type: string; date: string; summary: string}[];
}

export default function PatientPage(){
  const [data,setData] = useState<PatientMeData | null>(null);
  const [lang,setLang] = useState<Lang>('kn');

  useEffect(() => {
    fetch('/api/patient/me')
      .then((r) => r.json())
      .then((d: PatientMeData) => {
        setData(d);
        if(d.patient?.preferredLanguage) setLang(d.patient.preferredLanguage);
      })
      .catch(() => {});
  },[]);

  async function changeLang(next: Lang){
    setLang(next);
    await fetch('/api/patient/me',{
      method: 'PATCH',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({preferredLanguage: next}),
    }).catch(() => {});
  }

  if(!data){
    return (
      <div>
        <Navbar />
        <div className="p-6 text-sm">Loading health card...</div>
      </div>
    );
  }

  const dict = LABELS[lang] ?? LABELS.en;
  const pt = data.patient;

  return (
    <div>
      <Navbar />
      <main className="max-w-4xl mx-auto p-6 space-y-5 text-sm">
        <div className="flex flex-wrap justify-between items-center gap-3">
          <div>
            <h1 className="text-xl font-bold">{dict.title}: {pt.fullName}</h1>
            <p className="text-slate-600">{pt.age}y {pt.sex} · {pt.villageName} · {pt.careStatus}</p>
          </div>
          <div className="flex gap-1 text-xs">
            <button type="button" onClick={() => changeLang('en')} className={`px-2.5 py-1 border rounded ${lang === 'en' ? 'bg-blue-600 text-white' : 'bg-white'}`}>English</button>
            <button type="button" onClick={() => changeLang('kn')} className={`px-2.5 py-1 border rounded ${lang === 'kn' ? 'bg-blue-600 text-white' : 'bg-white'}`}>ಕನ್ನಡ</button>
            <button type="button" onClick={() => changeLang('mr')} className={`px-2.5 py-1 border rounded ${lang === 'mr' ? 'bg-blue-600 text-white' : 'bg-white'}`}>मराठी</button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="bg-white border p-4 rounded">
            <div className="text-xs text-slate-500">Control Status</div>
            <div className="text-lg font-bold mt-1">{data.overallControlStatus}</div>
          </div>
          <div className="bg-white border p-4 rounded">
            <div className="text-xs text-slate-500">{dict.nextVisit}</div>
            <div className="text-lg font-bold mt-1">
              {data.activePlan ? data.activePlan.nextFollowupDueDate : 'Not scheduled'}
              {data.daysUntilNextVisit !== null && (
                <span className="text-xs font-normal text-slate-600 ml-2">({data.daysUntilNextVisit} days)</span>
              )}
            </div>
          </div>
        </div>

        <div className="bg-white border p-4 rounded space-y-2">
          <h2 className="font-bold">{dict.meds}</h2>
          {data.activePlan ? (
            <table className="w-full text-left text-xs">
              <thead className="border-b bg-slate-50">
                <tr>
                  <th className="p-2">Medicine</th>
                  <th className="p-2">Dose</th>
                  <th className="p-2">Schedule</th>
                </tr>
              </thead>
              <tbody>
                {data.activePlan.medications.map((m,i) => (
                  <tr key={i} className="border-b last:border-0">
                    <td className="p-2 font-medium">{m.drug}</td>
                    <td className="p-2">{m.dose}</td>
                    <td className="p-2">{m.freq}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="text-slate-500 text-xs">No active prescription</div>
          )}
        </div>

        {/* simple table insted of chart */}
        <div className="bg-white border p-4 rounded space-y-2">
          <h2 className="font-bold">{dict.history}</h2>
          <table className="w-full text-left text-xs">
            <thead className="border-b bg-slate-50">
              <tr>
                <th className="p-2">Date</th>
                <th className="p-2">BP</th>
                <th className="p-2">Glucose</th>
              </tr>
            </thead>
            <tbody>
              {data.trendPoints.map((p,i) => (
                <tr key={i} className="border-b last:border-0">
                  <td className="p-2">{p.dateLabel}</td>
                  <td className="p-2">{p.sbp && p.dbp ? `${p.sbp}/${p.dbp}` : '-'}</td>
                  <td className="p-2">{p.glucose ?? '-'}</td>
                </tr>
              ))}
              {data.trendPoints.length === 0 && (
                <tr>
                  <td colSpan={3} className="p-2 text-slate-500">No readings yet</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="bg-white border p-4 rounded space-y-1 text-xs">
          <div className="font-bold text-sm mb-1">{dict.contacts}</div>
          {data.contacts.assignedAsha && <div>ASHA: {data.contacts.assignedAsha.fullName} ({data.contacts.assignedAsha.phoneNo})</div>}
          {data.contacts.aamFacility && <div>AAM: {data.contacts.aamFacility.name}</div>}
          {data.contacts.phcFacility && <div>PHC: {data.contacts.phcFacility.name}</div>}
        </div>

        <div className="bg-white border p-4 rounded space-y-2">
          <h2 className="font-bold">Timeline</h2>
          <div className="space-y-1.5 text-xs">
            {data.timeline.map((t) => (
              <div key={t.id} className="border-b pb-1 last:border-0">
                <span className="font-medium">{t.type}</span> ({t.date.slice(0,10)}): {t.summary}
              </div>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
