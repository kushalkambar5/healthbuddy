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
import { requirePatient } from '@/lib/auth/guard';
import { classifyLabGlucose, evaluateAnnualSurveillance } from '@/lib/clinical/rules';
import { addDaysIso, calculateAge, effectiveBp } from '@/lib/helpers';
import { patientLanguageSchema } from '@/lib/schemas';

export async function GET() {
  const auth = await requirePatient();
  if (!auth.ok) return auth.response;

  const [patient] = await db.select().from(patients).where(eq(patients.id, auth.user.id)).limit(1);
  if (!patient) {
    return NextResponse.json({ error: 'Patient not found' }, { status: 404 });
  }

  const [village, aamFacility, phcFacility, ashaWorker, cbacs, screenings, labs, plans, visits] = await Promise.all([
    db.select({ name: villages.name }).from(villages).where(eq(villages.id, patient.villageId)).limit(1).then((r) => r[0] ?? null),
    db.select({ id: facilities.id, name: facilities.name, address: facilities.address }).from(facilities).where(eq(facilities.id, patient.aamFacilityId)).limit(1).then((r) => r[0] ?? null),
    db.select({ id: facilities.id, name: facilities.name, address: facilities.address }).from(facilities).where(eq(facilities.id, patient.phcFacilityId)).limit(1).then((r) => r[0] ?? null),
    patient.assignedAshaId
      ? db.select({ fullName: staffUsers.fullName, phoneNo: staffUsers.phoneNo }).from(staffUsers).where(eq(staffUsers.id, patient.assignedAshaId)).limit(1).then((r) => r[0] ?? null)
      : Promise.resolve(null),
    db.select().from(cbacAssessments).where(eq(cbacAssessments.patientId, patient.id)).orderBy(desc(cbacAssessments.assessedAt)),
    db.select().from(initialScreenings).where(eq(initialScreenings.patientId, patient.id)).orderBy(desc(initialScreenings.screenedAt)),
    db.select().from(labConfirmations).where(eq(labConfirmations.patientId, patient.id)).orderBy(desc(labConfirmations.testedAt)),
    db.select().from(treatmentPlans).where(eq(treatmentPlans.patientId, patient.id)).orderBy(desc(treatmentPlans.startedAt)),
    db.select().from(routineFollowupVisits).where(eq(routineFollowupVisits.patientId, patient.id)).orderBy(desc(routineFollowupVisits.visitedAt)),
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

  for (const scr of screenings) {
    const bp = effectiveBp(scr);
    trendPoints.push({
      ts: new Date(scr.screenedAt).getTime(),
      dateLabel: new Date(scr.screenedAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
      sbp: bp.finalSbp,
      dbp: bp.finalDbp,
      glucose: scr.rbsMgDl,
    });
  }
  for (const visit of visits) {
    trendPoints.push({
      ts: new Date(visit.visitedAt).getTime(),
      dateLabel: new Date(visit.visitedAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
      sbp: visit.sbp,
      dbp: visit.dbp,
      glucose: visit.glucoseValueMgDl,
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
  for (const lab of labs) {
    const glucose = classifyLabGlucose(lab);
    timeline.push({
      id: `l-${lab.id}`,
      type: 'Lab Confirmation',
      date: lab.testedAt.toISOString(),
      summary: `${glucose.label} (FBS ${lab.fbsMgDl ?? '-'}, PPBS ${lab.ppbsMgDl ?? '-'})`,
    });
  }
  for (const scr of screenings) {
    const bp = effectiveBp(scr);
    timeline.push({
      id: `s-${scr.id}`,
      type: 'Initial Screening',
      date: scr.screenedAt.toISOString(),
      summary: `BP ${bp.finalSbp}/${bp.finalDbp} mmHg · Day-1 RBS ${scr.rbsMgDl} mg/dL`,
    });
  }
  for (const cbac of cbacs) {
    timeline.push({
      id: `c-${cbac.id}`,
      type: 'CBAC Risk Assessment',
      date: cbac.assessedAt.toISOString(),
      summary: `CBAC Score ${cbac.cbacScore}/10 (${cbac.isHighRisk ? 'High Risk' : 'Lower Risk'})`,
    });
  }
  timeline.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  return NextResponse.json({
    patient: {
      id: patient.id,
      fullName: patient.fullName,
      age: calculateAge(patient.dob),
      dob: patient.dob,
      sex: patient.sex,
      phoneNo: patient.phoneNo,
      abhaId: patient.abhaId,
      villageName: village?.name ?? '',
      preferredLanguage: patient.preferredLanguage,
      careStatus: patient.careStatus,
      hasHypertension: patient.hasHypertension,
      hasDiabetes: patient.hasDiabetes,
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON' }, { status: 400 });
  }

  const parsed = patientLanguageSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Language must be en, kn, or mr' }, { status: 400 });
  }

  try {
    const [updated] = await db
      .update(patients)
      .set({ preferredLanguage: parsed.data.preferredLanguage, updatedAt: new Date() })
      .where(eq(patients.id, auth.user.id))
      .returning({ id: patients.id, preferredLanguage: patients.preferredLanguage });

    return NextResponse.json({ patient: updated });
  } catch (err) {
    console.error('Language update failed:', err);
    return NextResponse.json({ error: 'Failed to update language preference' }, { status: 500 });
  }
}
