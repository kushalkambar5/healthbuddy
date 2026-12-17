import { NextResponse } from 'next/server';
import { and, desc, eq, ilike, inArray, or } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/db';
import {
  cbacAssessments,
  facilities,
  initialScreenings,
  patients,
  referrals,
  staffUsers,
  staffVillageAssignments,
  treatmentPlans,
  villages,
} from '@/db/schema';
import { recordCbac } from '@/lib/api';
import { getCatchmentCondition, requireStaff } from '@/lib/auth/guard';
import { calculateAge, effectiveBp, firstBy, isPgUniqueViolation } from '@/lib/helpers';
import { CARE_STATUS_VALUES, createPatientSchema, uuidSchema } from '@/lib/schemas';

const statusFilterSchema = z.enum(CARE_STATUS_VALUES);

export async function GET(request: Request) {
  const auth = await requireStaff();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const status = searchParams.get('status')?.trim();
  const villageId = searchParams.get('villageId')?.trim();
  const search = searchParams.get('search')?.trim();
  const rawLimit = Number(searchParams.get('limit') ?? '100');
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 250) : 100;

  const filters = [getCatchmentCondition(auth.user)];

  if (status && status !== 'ALL') {
    const parsedStatus = statusFilterSchema.safeParse(status);
    if (!parsedStatus.success) {
      return NextResponse.json({ error: `Unsupported status filter: ${status}` }, { status: 400 });
    }
    filters.push(eq(patients.careStatus, parsedStatus.data));
  }

  if (villageId && villageId !== 'ALL') {
    const parsedVillage = uuidSchema.safeParse(villageId);
    if (!parsedVillage.success) {
      return NextResponse.json({ error: 'Invalid villageId parameter' }, { status: 400 });
    }
    filters.push(eq(patients.villageId, parsedVillage.data));
  }

  if (search) {
    const pattern = `%${search}%`;
    const textFilter = or(
      ilike(patients.fullName, pattern),
      ilike(patients.phoneNo, pattern),
      ilike(patients.householdCode, pattern),
    );
    if (textFilter) filters.push(textFilter);
  }

  const patientRows = await db
    .select({
      id: patients.id,
      fullName: patients.fullName,
      dob: patients.dob,
      sex: patients.sex,
      phoneNo: patients.phoneNo,
      abhaId: patients.abhaId,
      householdCode: patients.householdCode,
      villageId: patients.villageId,
      villageName: villages.name,
      aamFacilityId: patients.aamFacilityId,
      phcFacilityId: patients.phcFacilityId,
      preferredLanguage: patients.preferredLanguage,
      careStatus: patients.careStatus,
      hasHypertension: patients.hasHypertension,
      hasDiabetes: patients.hasDiabetes,
      createdAt: patients.createdAt,
    })
    .from(patients)
    .innerJoin(villages, eq(patients.villageId, villages.id))
    .where(and(...filters))
    .orderBy(desc(patients.createdAt))
    .limit(limit);

  const patientIds = patientRows.map((p) => p.id);
  let latestCbac = new Map<string, typeof cbacAssessments.$inferSelect>();
  let latestScreening = new Map<string, typeof initialScreenings.$inferSelect>();
  let activePlans = new Map<string, typeof treatmentPlans.$inferSelect>();

  if (patientIds.length > 0) {
    const [cbacs, screenings, plans] = await Promise.all([
      db.select().from(cbacAssessments).where(inArray(cbacAssessments.patientId, patientIds)).orderBy(desc(cbacAssessments.assessedAt)),
      db.select().from(initialScreenings).where(inArray(initialScreenings.patientId, patientIds)).orderBy(desc(initialScreenings.screenedAt)),
      db.select().from(treatmentPlans).where(and(inArray(treatmentPlans.patientId, patientIds), eq(treatmentPlans.isActive, true))),
    ]);

    latestCbac = firstBy(cbacs, (c) => c.patientId);
    latestScreening = firstBy(screenings, (s) => s.patientId);
    activePlans = firstBy(plans, (pl) => pl.patientId);
  }

  const records = patientRows.map((pt) => {
    const cbac = latestCbac.get(pt.id);
    const scr = latestScreening.get(pt.id);
    const plan = activePlans.get(pt.id);
    return {
      ...pt,
      age: calculateAge(pt.dob),
      latestCbac: cbac
        ? {
            cbacScore: cbac.cbacScore,
            isHighRisk: cbac.isHighRisk,
            partBRedFlag: cbac.partBRedFlag,
            screeningCompleted: cbac.screeningCompleted,
            assessedAt: cbac.assessedAt,
          }
        : null,
      latestScreening: scr
        ? {
            ...effectiveBp(scr),
            rbsMgDl: scr.rbsMgDl,
            screenedAt: scr.screenedAt,
          }
        : null,
      activePlan: plan
        ? { nextFollowupDueDate: plan.nextFollowupDueDate, refillDays: plan.refillDays }
        : null,
    };
  });

  return NextResponse.json({ patients: records });
}

export async function POST(request: Request) {
  const auth = await requireStaff(['ASHA', 'ANM', 'CHO']);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON' }, { status: 400 });
  }

  const parsed = createPatientSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Please check the patient fields' },
      { status: 400 },
    );
  }

  const input = parsed.data;
  const age = calculateAge(input.dob);
  if (age < 30 || age > 120) {
    return NextResponse.json(
      { error: 'NP-NCD screening covers adults aged 30 to 120 years.' },
      { status: 400 },
    );
  }

  const [village] = await db
    .select({
      villageId: villages.id,
      villageName: villages.name,
      aamFacilityId: villages.aamFacilityId,
      aamName: facilities.name,
      parentPhcId: facilities.parentPhcId,
    })
    .from(villages)
    .innerJoin(facilities, eq(villages.aamFacilityId, facilities.id))
    .where(eq(villages.id, input.villageId))
    .limit(1);

  if (!village) {
    return NextResponse.json({ error: 'Village not found' }, { status: 404 });
  }

  if (auth.user.role === 'ASHA' && !auth.user.assignedVillageIds.includes(village.villageId)) {
    return NextResponse.json({ error: 'Village is outside your ASHA catchment' }, { status: 403 });
  }
  if ((auth.user.role === 'ANM' || auth.user.role === 'CHO') && village.aamFacilityId !== auth.user.facilityId) {
    return NextResponse.json({ error: 'Village is outside your AAM catchment' }, { status: 403 });
  }

  const phcFacilityId = village.parentPhcId ?? village.aamFacilityId;

  let assignedAshaId: string | null = auth.user.role === 'ASHA' ? auth.user.id : null;
  if (!assignedAshaId) {
    const [ashaRow] = await db
      .select({ staffId: staffVillageAssignments.staffId })
      .from(staffVillageAssignments)
      .innerJoin(staffUsers, eq(staffVillageAssignments.staffId, staffUsers.id))
      .where(and(eq(staffVillageAssignments.villageId, village.villageId), eq(staffUsers.role, 'ASHA')))
      .limit(1);
    assignedAshaId = ashaRow?.staffId ?? null;
  }

  try {
    const created = await db.transaction(async (tx) => {
      const [patient] = await tx
        .insert(patients)
        .values({
          fullName: input.fullName,
          dob: input.dob,
          sex: input.sex,
          phoneNo: input.phoneNo,
          abhaId: input.abhaId || null,
          householdCode: input.householdCode || null,
          villageId: village.villageId,
          assignedAshaId,
          aamFacilityId: village.aamFacilityId,
          phcFacilityId,
          preferredLanguage: input.preferredLanguage,
          careStatus: input.cbac?.partBRedFlag ? 'SUSPECTED' : 'UNSCREENED',
          registeredBy: auth.user.id,
        })
        .returning();

      let cbac: typeof cbacAssessments.$inferSelect | null = null;
      let referral: typeof referrals.$inferSelect | null = null;

      if (input.cbac) {
        ({ cbac, referral } = await recordCbac(tx, {
          patientId: patient.id,
          assessedBy: auth.user.id,
          age,
          sex: input.sex,
          fromFacilityId: village.aamFacilityId,
          targetFacilityId: phcFacilityId,
          cbac: input.cbac,
          defaultRedFlagReason: 'Urgent symptoms reported during household CBAC',
        }));
      }

      return {
        patient,
        cbac,
        referral,
        villageName: village.villageName,
        aamName: village.aamName,
      };
    });

    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    if (isPgUniqueViolation(err)) {
      return NextResponse.json(
        { error: 'That ABHA ID is already linked to another patient.' },
        { status: 409 },
      );
    }
    console.error('Patient registration failed:', err);
    return NextResponse.json({ error: 'Failed to register patient' }, { status: 500 });
  }
}
