import { NextResponse } from 'next/server';
import { desc, eq } from 'drizzle-orm';
import { db } from '@/db';
import {
  cbacAssessments,
  dropoutTasks,
  facilities,
  initialScreenings,
  labConfirmations,
  patients,
  referrals,
  routineFollowupVisits,
  staffUsers,
  treatmentPlans,
  villages,
} from '@/db/schema';
import { assertPatientAccess, requireAnyAuth } from '@/lib/auth/guard';
import { classifyLabGlucose, evaluateAnnualSurveillance } from '@/lib/clinical/rules';
import { classifyBp, classifyDay1Rbs } from '@/lib/clinical/scoring';
import { calculateAge, effectiveBp, isPgUniqueViolation } from '@/lib/helpers';
import { patientLanguageSchema, updatePatientSchema, uuidSchema } from '@/lib/schemas';

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAnyAuth();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: 'Invalid patient ID' }, { status: 400 });
  }

  const access = await assertPatientAccess(auth.user, id);
  if (!access.ok) return access.response;

  const patient = access.patient;

  const [village, aamFacility, phcFacility, ashaWorker, cbacs, screenings, ptRefs, labs, plans, visits, tasks] = await Promise.all([
    db.select({ name: villages.name, taluka: villages.taluka, district: villages.district }).from(villages).where(eq(villages.id, patient.villageId)).limit(1).then((r) => r[0] ?? null),
    db.select({ id: facilities.id, name: facilities.name, address: facilities.address }).from(facilities).where(eq(facilities.id, patient.aamFacilityId)).limit(1).then((r) => r[0] ?? null),
    db.select({ id: facilities.id, name: facilities.name, address: facilities.address }).from(facilities).where(eq(facilities.id, patient.phcFacilityId)).limit(1).then((r) => r[0] ?? null),
    patient.assignedAshaId
      ? db.select({ id: staffUsers.id, fullName: staffUsers.fullName, phoneNo: staffUsers.phoneNo }).from(staffUsers).where(eq(staffUsers.id, patient.assignedAshaId)).limit(1).then((r) => r[0] ?? null)
      : Promise.resolve(null),
    db.select().from(cbacAssessments).where(eq(cbacAssessments.patientId, patient.id)).orderBy(desc(cbacAssessments.assessedAt)),
    db.select().from(initialScreenings).where(eq(initialScreenings.patientId, patient.id)).orderBy(desc(initialScreenings.screenedAt)),
    db.select().from(referrals).where(eq(referrals.patientId, patient.id)).orderBy(desc(referrals.createdAt)),
    db.select().from(labConfirmations).where(eq(labConfirmations.patientId, patient.id)).orderBy(desc(labConfirmations.testedAt)),
    db.select().from(treatmentPlans).where(eq(treatmentPlans.patientId, patient.id)).orderBy(desc(treatmentPlans.startedAt)),
    db.select().from(routineFollowupVisits).where(eq(routineFollowupVisits.patientId, patient.id)).orderBy(desc(routineFollowupVisits.visitedAt)),
    db.select().from(dropoutTasks).where(eq(dropoutTasks.patientId, patient.id)).orderBy(desc(dropoutTasks.createdAt)),
  ]);

  const enrichedScreenings = screenings.map((scr) => {
    const bp = effectiveBp(scr);
    return {
      ...scr,
      ...bp,
      bpCategory: classifyBp(bp.finalSbp, bp.finalDbp),
      rbsCategory: classifyDay1Rbs(scr.rbsMgDl),
    };
  });

  const enrichedLabs = labs.map((lab) => ({
    ...lab,
    glucoseClassification: classifyLabGlucose(lab),
  }));

  return NextResponse.json({
    patient: {
      ...patient,
      age: calculateAge(patient.dob),
      villageName: village?.name ?? '',
      taluka: village?.taluka ?? '',
      district: village?.district ?? 'Belagavi',
      aamFacility,
      phcFacility,
      assignedAsha: ashaWorker,
    },
    cbacAssessments: cbacs,
    initialScreenings: enrichedScreenings,
    referrals: ptRefs,
    labConfirmations: enrichedLabs,
    treatmentPlans: plans,
    activeTreatmentPlan: plans.find((p) => p.isActive) ?? null,
    followupVisits: visits,
    dropoutTasks: tasks,
    annualSurveillance: evaluateAnnualSurveillance(labs),
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAnyAuth();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: 'Invalid patient ID' }, { status: 400 });
  }

  const access = await assertPatientAccess(auth.user, id);
  if (!access.ok) return access.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON' }, { status: 400 });
  }

  if (auth.user.userType === 'PATIENT') {
    const parsedLang = patientLanguageSchema.safeParse(body);
    if (!parsedLang.success) {
      return NextResponse.json({ error: 'Language must be en, kn, or mr' }, { status: 400 });
    }
    const [updated] = await db
      .update(patients)
      .set({ preferredLanguage: parsedLang.data.preferredLanguage, updatedAt: new Date() })
      .where(eq(patients.id, id))
      .returning();
    return NextResponse.json({ patient: updated });
  }

  const parsedPatch = updatePatientSchema.safeParse(body);
  if (!parsedPatch.success) {
    return NextResponse.json(
      { error: parsedPatch.error.issues[0]?.message ?? 'Invalid update fields' },
      { status: 400 },
    );
  }

  const patch = parsedPatch.data;
  const updates: Partial<typeof patients.$inferInsert> = { updatedAt: new Date() };
  if (patch.preferredLanguage !== undefined) updates.preferredLanguage = patch.preferredLanguage;
  if (patch.phoneNo !== undefined) updates.phoneNo = patch.phoneNo;
  if (patch.abhaId !== undefined) updates.abhaId = patch.abhaId || null;

  try {
    const [updated] = await db
      .update(patients)
      .set(updates)
      .where(eq(patients.id, id))
      .returning();
    return NextResponse.json({ patient: updated });
  } catch (err) {
    if (isPgUniqueViolation(err)) {
      return NextResponse.json({ error: 'That ABHA ID belongs to another patient' }, { status: 409 });
    }
    console.error('Patient update failed:', err);
    return NextResponse.json({ error: 'Failed to update patient details' }, { status: 500 });
  }
}
