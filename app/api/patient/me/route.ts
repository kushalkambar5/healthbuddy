import { NextResponse } from 'next/server';
import { desc, eq } from 'drizzle-orm';
import { db } from '@/db';
import {
  cbacAssessments,
  facilities,
  initialScreenings,
  labConfirmations,
  patients,
  routineFollowupVisits,
  staffUsers,
  treatmentPlans,
  villages,
} from '@/db/schema';
import { parseJsonBody } from '@/lib/api';
import { requirePatient } from '@/lib/auth/guard';
import { classifyLabGlucose, evaluateAnnualSurveillance } from '@/lib/clinical/rules';
import { addDaysIso, calculateAge, getEffectiveBp } from '@/lib/helpers';
import { patientLanguageSchema } from '@/lib/schemas';

export async function GET() {
  const auth = await requirePatient();
  if (!auth.ok) return auth.response;

  const [pt] = await db.select().from(patients).where(eq(patients.id, auth.user.id)).limit(1);
  if (!pt) {
    return NextResponse.json({ error: 'Patient not found' }, { status: 404 });
  }

  const [vRow, aamFacility, phcFacility, ashaWorker, cbacs, screenings, labs, plans, visits] = await Promise.all([
    db.select({ name: villages.name }).from(villages).where(eq(villages.id, pt.villageId)).limit(1).then((r) => r[0] ?? null),
    db.select({ id: facilities.id, name: facilities.name, address: facilities.address }).from(facilities).where(eq(facilities.id, pt.aamFacilityId)).limit(1).then((r) => r[0] ?? null),
    db.select({ id: facilities.id, name: facilities.name, address: facilities.address }).from(facilities).where(eq(facilities.id, pt.phcFacilityId)).limit(1).then((r) => r[0] ?? null),
    pt.assignedAshaId
      ? db.select({ fullName: staffUsers.fullName, phoneNo: staffUsers.phoneNo }).from(staffUsers).where(eq(staffUsers.id, pt.assignedAshaId)).limit(1).then((r) => r[0] ?? null)
      : Promise.resolve(null),
    db.select().from(cbacAssessments).where(eq(cbacAssessments.patientId, pt.id)).orderBy(desc(cbacAssessments.assessedAt)),
    db.select().from(initialScreenings).where(eq(initialScreenings.patientId, pt.id)).orderBy(desc(initialScreenings.screenedAt)),
    db.select().from(labConfirmations).where(eq(labConfirmations.patientId, pt.id)).orderBy(desc(labConfirmations.testedAt)),
    db.select().from(treatmentPlans).where(eq(treatmentPlans.patientId, pt.id)).orderBy(desc(treatmentPlans.startedAt)),
    db.select().from(routineFollowupVisits).where(eq(routineFollowupVisits.patientId, pt.id)).orderBy(desc(routineFollowupVisits.visitedAt)),
  ]);

  const activePlan = plans.find((p) => p.isActive) ?? null;
  const latestVisit = visits[0] ?? null;

  let overallControlStatus: 'CONTROLLED' | 'UNCONTROLLED' | 'CRITICAL_ALERT' | 'MONITORING' = 'MONITORING';
  if (latestVisit) {
    if (latestVisit.bpControlStatus === 'CRITICAL_ALERT' || latestVisit.glucoseControlStatus === 'CRITICAL_ALERT') {
      overallControlStatus = 'CRITICAL_ALERT';
    } else if (latestVisit.bpControlStatus === 'UNCONTROLLED' || latestVisit.glucoseControlStatus === 'UNCONTROLLED') {
      overallControlStatus = 'UNCONTROLLED';
    } else if (latestVisit.bpControlStatus === 'CONTROLLED') {
      overallControlStatus = 'CONTROLLED';
    }
  }

  let daysUntilNextVisit: number | null = null;
  if (activePlan) {
    const dueMs = new Date(`${activePlan.nextFollowupDueDate}T00:00:00Z`).getTime();
    const todayMs = new Date(`${addDaysIso(0)}T00:00:00Z`).getTime();
    daysUntilNextVisit = Math.round((dueMs - todayMs) / (24 * 3600 * 1000));
  }

  const trendPoints: { ts: number; dateLabel: string; sbp: number | null; dbp: number | null; glucose: number | null }[] = [];

  for (const s of screenings) {
    const bp = getEffectiveBp(s);
    trendPoints.push({
      ts: new Date(s.screenedAt).getTime(),
      dateLabel: new Date(s.screenedAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
      sbp: bp.finalSbp,
      dbp: bp.finalDbp,
      glucose: s.rbsMgDl,
    });
  }
  for (const v of visits) {
    trendPoints.push({
      ts: new Date(v.visitedAt).getTime(),
      dateLabel: new Date(v.visitedAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
      sbp: v.sbp,
      dbp: v.dbp,
      glucose: v.glucoseValueMgDl,
    });
  }
  trendPoints.sort((a, b) => a.ts - b.ts);

  const timeline: { id: string; type: string; date: string; summary: string }[] = [];
  for (const v of visits) {
    timeline.push({
      id: `v-${v.id}`,
      type: '30-Day Checkup',
      date: v.visitedAt.toISOString(),
      summary: `BP ${v.sbp}/${v.dbp} mmHg${v.glucoseType && v.glucoseValueMgDl ? ` · ${v.glucoseType} ${v.glucoseValueMgDl} mg/dL` : ''} · Refill ${v.medicineRefillIssuedDays} days`,
    });
  }
  for (const l of labs) {
    const g = classifyLabGlucose(l);
    timeline.push({
      id: `l-${l.id}`,
      type: 'Lab Confirmation',
      date: l.testedAt.toISOString(),
      summary: `${g.label} (FBS ${l.fbsMgDl ?? '-'}, PPBS ${l.ppbsMgDl ?? '-'})`,
    });
  }
  for (const s of screenings) {
    const bp = getEffectiveBp(s);
    timeline.push({
      id: `s-${s.id}`,
      type: 'Initial Screening',
      date: s.screenedAt.toISOString(),
      summary: `BP ${bp.finalSbp}/${bp.finalDbp} mmHg · Day-1 RBS ${s.rbsMgDl} mg/dL`,
    });
  }
  for (const c of cbacs) {
    timeline.push({
      id: `c-${c.id}`,
      type: 'CBAC Risk Assessment',
      date: c.assessedAt.toISOString(),
      summary: `CBAC Score ${c.cbacScore}/10 (${c.isHighRisk ? 'High Risk' : 'Lower Risk'})`,
    });
  }
  timeline.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  return NextResponse.json({
    patient: {
      id: pt.id,
      fullName: pt.fullName,
      age: calculateAge(pt.dob),
      dob: pt.dob,
      sex: pt.sex,
      phoneNo: pt.phoneNo,
      abhaId: pt.abhaId,
      villageName: vRow?.name ?? '',
      preferredLanguage: pt.preferredLanguage,
      careStatus: pt.careStatus,
      hasHypertension: pt.hasHypertension,
      hasDiabetes: pt.hasDiabetes,
    },
    overallControlStatus,
    activePlan,
    daysUntilNextVisit,
    trendPoints,
    contacts: {
      aamFacility,
      phcFacility,
      assignedAsha: ashaWorker,
    },
    annualSurveillance: evaluateAnnualSurveillance(labs),
    timeline,
  });
}

export async function PATCH(request: Request) {
  const auth = await requirePatient();
  if (!auth.ok) return auth.response;

  try {
    const parsed = await parseJsonBody(request, patientLanguageSchema, 'Language must be en, kn, or mr');
    if (!parsed.ok) {
      return NextResponse.json({ error: 'Language must be en, kn, or mr' }, { status: 400 });
    }

    const [updated] = await db
      .update(patients)
      .set({ preferredLanguage: parsed.data.preferredLanguage, updatedAt: new Date() })
      .where(eq(patients.id, auth.user.id))
      .returning({ id: patients.id, preferredLanguage: patients.preferredLanguage });

    return NextResponse.json({ patient: updated });
  } catch {
    return NextResponse.json({ error: 'Could not update language preference' }, { status: 500 });
  }
}
